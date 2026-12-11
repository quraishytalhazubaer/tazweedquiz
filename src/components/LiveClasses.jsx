import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Hand, LoaderCircle, MessageCircle, Mic, MicOff, MonitorOff, MonitorUp, MoreVertical, PhoneOff, Plus, RefreshCw, RotateCcw, Send, Users, Video, VideoOff, X } from 'lucide-react'
import { supabase } from '../supabaseClient'

const SCREEN_SHARE_SOURCE = 'screen_share'
const CLASS_INTERACTION_TOPIC = 'class-interactions'
const MAX_COMMENT_LENGTH = 500
const MAX_CLASS_COMMENTS = 100
const DEFAULT_MEDIA_PERMISSIONS = {
  canPublishMicrophone: true,
  canPublishCamera: true,
  canPublishScreen: true,
}

const invokeLiveClassFunction = async (body) => {
  const { data, error } = await supabase.functions.invoke('livekit-token', { body })
  if (error) {
    let message = error.message
    if (error.context && typeof error.context.clone === 'function') {
      try {
        const responseBody = await error.context.clone().json()
        message = responseBody.error || message
      } catch {
        // Keep the Functions client's message if the response isn't JSON.
      }
    }
    throw new Error(message || 'লাইভ ক্লাসের অনুরোধ সম্পন্ন করা যায়নি।')
  }
  if (data?.error) throw new Error(data.error)
  return data
}

function MediaTrack({ track, video, muted, fit = 'cover' }) {
  const mediaRef = useRef(null)

  useEffect(() => {
    const element = mediaRef.current
    if (!track || !element) return undefined
    track.attach(element)
    return () => {
      track.detach(element)
    }
  }, [track])

  if (video) {
    return <video ref={mediaRef} autoPlay playsInline muted={muted} className={`h-full w-full object-${fit}`} />
  }
  return <audio ref={mediaRef} autoPlay muted={muted} className="hidden" />
}

function LiveClasses({ user, activeBatches = [], canManage = false, onNotify }) {
  const userId = user?.user?.id
  const isStaff = ['teacher', 'admin'].includes(user?.role)
  const [classes, setClasses] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [title, setTitle] = useState('')
  const [batch, setBatch] = useState('')
  const selectedBatch = activeBatches.includes(batch) ? batch : activeBatches[0] || ''
  const [creating, setCreating] = useState(false)
  const [joiningId, setJoiningId] = useState('')
  const [currentClass, setCurrentClass] = useState(null)
  const [room, setRoom] = useState(null)
  const [participants, setParticipants] = useState([])
  const [isCameraEnabled, setIsCameraEnabled] = useState(false)
  const [isMicrophoneEnabled, setIsMicrophoneEnabled] = useState(false)
  const [isScreenShareEnabled, setIsScreenShareEnabled] = useState(false)
  const [mediaPermissions, setMediaPermissions] = useState(DEFAULT_MEDIA_PERMISSIONS)
  const [moderationRoster, setModerationRoster] = useState([])
  const [moderationRosterLoading, setModerationRosterLoading] = useState(true)
  const [moderationError, setModerationError] = useState('')
  const [moderatingParticipantId, setModeratingParticipantId] = useState('')
  const [openModerationMenuId, setOpenModerationMenuId] = useState('')
  const [myHandRaised, setMyHandRaised] = useState(false)
  const [raisedHands, setRaisedHands] = useState({})
  const [classComments, setClassComments] = useState([])
  const [commentDraft, setCommentDraft] = useState('')
  const [isCommentPanelOpen, setIsCommentPanelOpen] = useState(false)
  const [isSendingComment, setIsSendingComment] = useState(false)
  const [commentError, setCommentError] = useState('')
  const [unreadCommentCount, setUnreadCommentCount] = useState(0)
  const commentOpenRef = useRef(false)
  const commentEndRef = useRef(null)
  const [roomError, setRoomError] = useState('')
  const isCurrentClassModerator = Boolean(
    room
    && currentClass
    && isStaff
    && canManage
    && (user?.role === 'admin' || currentClass.created_by === userId),
  )
  const loadClasses = useCallback(async () => {
    setLoadError('')
    const { data, error } = await supabase
      .from('live_classes')
      .select('id, title, batch, created_by, created_at')
      .eq('status', 'active')
      .order('created_at', { ascending: false })
    if (error) {
      console.error('Failed to load live classes:', error)
      setLoadError(error.message || 'লাইভ ক্লাস লোড করা যায়নি।')
    } else {
      setClasses(data || [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    const initialLoad = window.setTimeout(loadClasses, 0)
    const refresh = window.setInterval(loadClasses, 20000)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(refresh)
    }
  }, [loadClasses])

  const leaveRoom = useCallback(async () => {
    if (room) await room.disconnect()
    setRoom(null)
    setCurrentClass(null)
    setParticipants([])
    setIsCameraEnabled(false)
    setIsMicrophoneEnabled(false)
    setIsScreenShareEnabled(false)
    setMediaPermissions(DEFAULT_MEDIA_PERMISSIONS)
    setModerationRoster([])
    setModerationRosterLoading(true)
    setModerationError('')
    setOpenModerationMenuId('')
    setMyHandRaised(false)
    setRaisedHands({})
    setClassComments([])
    setCommentDraft('')
    setIsCommentPanelOpen(false)
    commentOpenRef.current = false
    setUnreadCommentCount(0)
    setCommentError('')
    setRoomError('')
    await loadClasses()
  }, [loadClasses, room])

  useEffect(() => () => {
    if (room) room.disconnect()
  }, [room])

  const joinClass = async (liveClass) => {
    setJoiningId(liveClass.id)
    setRoomError('')
    setModerationRoster([])
    setModerationRosterLoading(true)
    setModerationError('')
    setOpenModerationMenuId('')
    setMyHandRaised(false)
    setRaisedHands({})
    setIsCameraEnabled(false)
    setIsMicrophoneEnabled(false)
    setIsScreenShareEnabled(false)
    setClassComments([])
    setCommentDraft('')
    setIsCommentPanelOpen(true)
    commentOpenRef.current = true
    setUnreadCommentCount(0)
    setCommentError('')
    let nextRoom
    try {
      const { Room, RoomEvent } = await import('livekit-client')
      const { data, error } = await supabase.functions.invoke('livekit-token', {
        body: { classId: liveClass.id },
      })
      if (error) {
        let message = error.message
        if (error.context && typeof error.context.clone === 'function') {
          try {
            const body = await error.context.clone().json()
            message = body.error || message
          } catch {
            // Keep the Functions client's message if the response isn't JSON.
          }
        }
        throw new Error(message || 'লাইভ ক্লাসে যোগ দেওয়া যায়নি।')
      }
      if (data?.error) throw new Error(data.error)
      if (!data?.serverUrl || !data?.token) throw new Error('LiveKit connection details were not returned.')
      const joiningPermissions = data.permissions || DEFAULT_MEDIA_PERMISSIONS
      setMediaPermissions(joiningPermissions)

      nextRoom = new Room({ adaptiveStream: true, dynacast: true })
      const syncParticipants = () => setParticipants([
        nextRoom.localParticipant,
        ...nextRoom.remoteParticipants.values(),
      ])
      const handleLocalTrackPublished = (publication) => {
        if (publication.source === SCREEN_SHARE_SOURCE) setIsScreenShareEnabled(true)
        syncParticipants()
      }
      const handleLocalTrackUnpublished = (publication) => {
        if (publication.source === SCREEN_SHARE_SOURCE) setIsScreenShareEnabled(false)
        syncParticipants()
      }
      const handleTrackMuted = (publication, participant) => {
        if (participant?.identity === userId) {
          if (publication.source === 'microphone') setIsMicrophoneEnabled(false)
          if (publication.source === 'camera') setIsCameraEnabled(false)
          if (publication.source === SCREEN_SHARE_SOURCE) setIsScreenShareEnabled(false)
        }
        syncParticipants()
      }
      const handleTrackUnmuted = (publication, participant) => {
        if (participant?.identity === userId) {
          if (publication.source === 'microphone') setIsMicrophoneEnabled(true)
          if (publication.source === 'camera') setIsCameraEnabled(true)
          if (publication.source === SCREEN_SHARE_SOURCE) setIsScreenShareEnabled(true)
        }
        syncParticipants()
      }
      const handleRoomData = (payload, participant, _kind, topic) => {
        if (topic !== CLASS_INTERACTION_TOPIC || !participant) return
        let data
        try {
          data = JSON.parse(new TextDecoder().decode(payload))
        } catch {
          return
        }

        if (data.type === 'raise_hand' && typeof data.raised === 'boolean') {
          setRaisedHands((current) => {
            const next = { ...current }
            if (data.raised) {
              next[participant.identity] = {
                name: participant.name || participant.identity,
                raisedAt: Number.isFinite(data.createdAt) && Math.abs(data.createdAt) <= 8.64e15
                  ? data.createdAt
                  : Date.now(),
              }
            } else {
              delete next[participant.identity]
            }
            return next
          })
          if (participant.identity === userId) setMyHandRaised(data.raised)
          return
        }

        if (data.type !== 'comment' || typeof data.text !== 'string') return
        const text = data.text.trim()
        if (!text || text.length > MAX_COMMENT_LENGTH) return
        const message = {
          id: typeof data.id === 'string' && data.id ? data.id.slice(0, 100) : crypto.randomUUID(),
          senderId: participant.identity,
          senderName: participant.name || participant.identity,
          text,
          createdAt: Number.isFinite(data.createdAt) && Math.abs(data.createdAt) <= 8.64e15
            ? data.createdAt
            : Date.now(),
        }
        setClassComments((current) => (
          current.some((entry) => entry.id === message.id)
            ? current
            : [...current, message].slice(-MAX_CLASS_COMMENTS)
        ))
        if (participant.identity !== userId && !commentOpenRef.current) {
          setUnreadCommentCount((count) => count + 1)
        }
      }
      ;[
        RoomEvent.TrackSubscribed,
        RoomEvent.TrackUnsubscribed,
        RoomEvent.ParticipantConnected,
        RoomEvent.ParticipantDisconnected,
      ].forEach((event) => nextRoom.on(event, syncParticipants))
      nextRoom.on(RoomEvent.TrackMuted, handleTrackMuted)
      nextRoom.on(RoomEvent.TrackUnmuted, handleTrackUnmuted)
      nextRoom.on(RoomEvent.LocalTrackPublished, handleLocalTrackPublished)
      nextRoom.on(RoomEvent.LocalTrackUnpublished, handleLocalTrackUnpublished)
      nextRoom.on(RoomEvent.DataReceived, handleRoomData)
      nextRoom.on(RoomEvent.Disconnected, () => {
        setRoom(null)
        setCurrentClass(null)
        setParticipants([])
        setIsCameraEnabled(false)
        setIsMicrophoneEnabled(false)
        setIsScreenShareEnabled(false)
        setMediaPermissions(DEFAULT_MEDIA_PERMISSIONS)
        setModerationRoster([])
        setModerationRosterLoading(true)
        setMyHandRaised(false)
        setRaisedHands({})
        setClassComments([])
        setIsCommentPanelOpen(false)
        commentOpenRef.current = false
        setUnreadCommentCount(0)
        setCommentError('')
      })
      await nextRoom.connect(data.serverUrl, data.token)
      setRoom(nextRoom)
      setCurrentClass(liveClass)
      syncParticipants()
    } catch (error) {
      if (nextRoom && nextRoom.state !== 'disconnected') await nextRoom.disconnect()
      console.error('Failed to join live class:', error)
      onNotify?.(error.message || 'লাইভ ক্লাসে যোগ দেওয়া যায়নি।', 'error')
    } finally {
      setJoiningId('')
    }
  }

  const refreshModerationRoster = useCallback(async (showLoading = false) => {
    if (!isCurrentClassModerator || !currentClass) return
    if (showLoading) setModerationRosterLoading(true)
    try {
      const data = await invokeLiveClassFunction({
        action: 'roster',
        classId: currentClass.id,
      })
      setModerationRoster(data.participants || [])
      setModerationError('')
    } catch (error) {
      console.error('Failed to load the live class roster:', error)
      setModerationError(error.message || 'শিক্ষার্থীদের তালিকা লোড করা যায়নি।')
    } finally {
      if (showLoading) setModerationRosterLoading(false)
    }
  }, [currentClass, isCurrentClassModerator])

  useEffect(() => {
    if (!room || !currentClass || !isCurrentClassModerator) return undefined
    const initialLoad = window.setTimeout(() => refreshModerationRoster(true), 0)
    const refresh = window.setInterval(() => refreshModerationRoster(), 6000)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(refresh)
    }
  }, [currentClass, isCurrentClassModerator, refreshModerationRoster, room])

  useEffect(() => {
    if (!room || !currentClass || isCurrentClassModerator || user?.role !== 'student') return undefined
    let active = true
    const refreshPermissions = async () => {
      try {
        const data = await invokeLiveClassFunction({
          action: 'my_permissions',
          classId: currentClass.id,
        })
        if (active) setMediaPermissions(data.permissions || DEFAULT_MEDIA_PERMISSIONS)
      } catch (error) {
        console.error('Failed to refresh live class permissions:', error)
        if (active) setRoomError(error.message || 'ক্লাসের media permission লোড করা যায়নি।')
      }
    }
    const initialLoad = window.setTimeout(refreshPermissions, 0)
    const refresh = window.setInterval(refreshPermissions, 5000)
    return () => {
      active = false
      window.clearTimeout(initialLoad)
      window.clearInterval(refresh)
    }
  }, [currentClass, isCurrentClassModerator, room, user?.role])

  const updateParticipantPermissions = async (participant, permissions) => {
    setModeratingParticipantId(participant.identity)
    try {
      await invokeLiveClassFunction({
        action: 'moderate',
        classId: currentClass.id,
        participantId: participant.identity,
        permissions,
      })
      setModerationRoster((roster) => roster.map((entry) => (
        entry.identity === participant.identity ? { ...entry, permissions } : entry
      )))
      setModerationError('')
    } catch (error) {
      console.error('Could not update student media permissions:', error)
      setModerationError(error.message || 'শিক্ষার্থীর media permission পরিবর্তন করা যায়নি।')
    } finally {
      setModeratingParticipantId('')
    }
  }

  const resetParticipantPermissions = async (participant) => {
    setOpenModerationMenuId('')
    await updateParticipantPermissions(participant, DEFAULT_MEDIA_PERMISSIONS)
  }

  const createClass = async (event) => {
    event.preventDefault()
    if (!title.trim() || !selectedBatch) return
    setCreating(true)
    try {
      const { data, error } = await supabase
        .from('live_classes')
        .insert({
          title: title.trim(),
          batch: selectedBatch,
          room_name: crypto.randomUUID(),
          created_by: userId,
        })
        .select('id, title, batch, created_by, created_at')
        .single()
      if (error) throw error
      setTitle('')
      setClasses((current) => [data, ...current])
      await joinClass(data)
    } catch (error) {
      console.error('Failed to create live class:', error)
      onNotify?.(error.message || 'লাইভ ক্লাস শুরু করা যায়নি।', 'error')
    } finally {
      setCreating(false)
    }
  }

  const endClass = async (liveClass) => {
    try {
      const { data, error } = await supabase.functions.invoke('livekit-token', {
        body: { action: 'end', classId: liveClass.id },
      })
      if (error) {
        let message = error.message
        if (error.context && typeof error.context.clone === 'function') {
          try {
            const body = await error.context.clone().json()
            message = body.error || message
          } catch {
            // Keep the Functions client's message if the response isn't JSON.
          }
        }
        throw new Error(message || 'লাইভ ক্লাস বন্ধ করা যায়নি।')
      }
      if (data?.error) throw new Error(data.error)
    } catch (error) {
      console.error('Failed to end live class:', error)
      onNotify?.(error.message || 'লাইভ ক্লাস বন্ধ করা যায়নি।', 'error')
      return
    }
    if (currentClass?.id === liveClass.id) await leaveRoom()
    else await loadClasses()
    onNotify?.('লাইভ ক্লাস শেষ হয়েছে।')
  }

  const toggleMicrophone = async () => {
    if (!mediaPermissions.canPublishMicrophone) return
    try {
      const enabled = !isMicrophoneEnabled
      await room.localParticipant.setMicrophoneEnabled(enabled)
      setIsMicrophoneEnabled(enabled)
    } catch (error) {
      console.error('Could not change microphone state:', error)
      setRoomError('মাইক্রোফোন চালু করা যায়নি। ব্রাউজারের অনুমতি পরীক্ষা করুন।')
    }
  }

  const toggleCamera = async () => {
    if (!mediaPermissions.canPublishCamera) return
    try {
      const enabled = !isCameraEnabled
      await room.localParticipant.setCameraEnabled(enabled)
      setIsCameraEnabled(enabled)
    } catch (error) {
      console.error('Could not change camera state:', error)
      setRoomError('ক্যামেরা চালু করা যায়নি। ব্রাউজারের অনুমতি পরীক্ষা করুন।')
    }
  }

  const toggleScreenShare = async () => {
    if (!mediaPermissions.canPublishScreen) return
    try {
      const enabled = !isScreenShareEnabled
      await room.localParticipant.setScreenShareEnabled(enabled)
      setIsScreenShareEnabled(enabled)
    } catch (error) {
      console.error('Could not change screen sharing state:', error)
      setRoomError('স্ক্রিন শেয়ার করা যায়নি। ব্রাউজার অনুমতি দিন এবং HTTPS-এ চেষ্টা করুন।')
    }
  }

  const publishClassInteraction = async (message) => {
    const payload = new TextEncoder().encode(JSON.stringify(message))
    await room.localParticipant.publishData(payload, {
      reliable: true,
      topic: CLASS_INTERACTION_TOPIC,
    })
  }

  const toggleRaiseHand = async () => {
    const raised = !myHandRaised
    const createdAt = Date.now()
    try {
      await publishClassInteraction({ type: 'raise_hand', raised, createdAt })
      setMyHandRaised(raised)
      setRaisedHands((current) => {
        const next = { ...current }
        if (raised) next[userId] = { name: user.name || 'আপনি', raisedAt: createdAt }
        else delete next[userId]
        return next
      })
    } catch (error) {
      console.error('Could not send raise-hand status:', error)
      setRoomError('হাত তোলার status পাঠানো যায়নি। আবার চেষ্টা করুন।')
    }
  }

  const sendClassComment = async (event) => {
    event.preventDefault()
    const text = commentDraft.trim()
    if (!text || text.length > MAX_COMMENT_LENGTH || isSendingComment) return
    const message = {
      type: 'comment',
      id: crypto.randomUUID(),
      text,
      createdAt: Date.now(),
    }
    setIsSendingComment(true)
    setCommentError('')
    try {
      await publishClassInteraction(message)
      setClassComments((current) => (
        current.some((entry) => entry.id === message.id)
          ? current
          : [...current, {
            id: message.id,
            senderId: userId,
            senderName: user.name || 'আপনি',
            text,
            createdAt: message.createdAt,
          }].slice(-MAX_CLASS_COMMENTS)
      ))
      setCommentDraft('')
    } catch (error) {
      console.error('Could not send class comment:', error)
      setCommentError('Comment পাঠানো যায়নি। আবার চেষ্টা করুন।')
    } finally {
      setIsSendingComment(false)
    }
  }

  const toggleCommentPanel = () => {
    const open = !commentOpenRef.current
    commentOpenRef.current = open
    setIsCommentPanelOpen(open)
    if (open) setUnreadCommentCount(0)
  }

  useEffect(() => {
    if (isCommentPanelOpen) commentEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [classComments, isCommentPanelOpen])

  if (room && currentClass) {
    return (
      <section className="space-y-5 animate-slide-in">
        <header className="rounded-3xl bg-emerald-950 p-5 text-white">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-200"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" /> Live class · {currentClass.batch}</p>
            <h2 className="mt-1 text-xl font-black">{currentClass.title}</h2>
          </div>
        </header>
        {(!mediaPermissions.canPublishMicrophone || !mediaPermissions.canPublishCamera || !mediaPermissions.canPublishScreen) && (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
            এই ক্লাসে কিছু audio/video permission শিক্ষক দ্বারা সীমিত করা হয়েছে।
          </p>
        )}
        {roomError && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">{roomError}</p>}
        {moderationError && isCurrentClassModerator && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{moderationError}</p>
        )}
        {moderationRosterLoading && isCurrentClassModerator && (
          <p role="status" className="text-xs font-semibold text-slate-500">অংশগ্রহণকারীদের control লোড হচ্ছে...</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[...participants]
            .sort((first, second) => {
              const firstIsSharing = [...first.trackPublications.values()].some((publication) => (
                publication.source === SCREEN_SHARE_SOURCE && publication.track
              ))
              const secondIsSharing = [...second.trackPublications.values()].some((publication) => (
                publication.source === SCREEN_SHARE_SOURCE && publication.track
              ))
              return Number(secondIsSharing) - Number(firstIsSharing)
            })
            .map((participant) => {
            const videoPublications = [...participant.trackPublications.values()].filter((publication) => (
              publication.kind === 'video' && publication.track
            ))
            const screenPublication = videoPublications.find((publication) => (
              publication.source === SCREEN_SHARE_SOURCE
            ))
            const videoPublication = screenPublication || videoPublications[0]
            const audioPublications = [...participant.trackPublications.values()].filter((publication) => (
              publication.kind === 'audio' && publication.track
            ))
            const isLocal = participant.identity === userId
            const moderationParticipant = moderationRoster.find((entry) => entry.identity === participant.identity)
            const isModerating = moderatingParticipantId === participant.identity
            const moderationControls = [
              { key: 'canPublishMicrophone', label: 'মাইক', allowedIcon: Mic, blockedIcon: MicOff },
              { key: 'canPublishCamera', label: 'ক্যামেরা', allowedIcon: Video, blockedIcon: VideoOff },
              { key: 'canPublishScreen', label: 'স্ক্রিন শেয়ার', allowedIcon: MonitorUp, blockedIcon: MonitorOff },
            ]
            const screenControl = moderationControls[2]
            const ScreenAllowedIcon = screenControl.allowedIcon
            const ScreenBlockedIcon = screenControl.blockedIcon
            const screenAllowed = moderationParticipant?.permissions[screenControl.key]
            const screenPermissions = moderationParticipant && {
              ...moderationParticipant.permissions,
              [screenControl.key]: !screenAllowed,
            }
            return (
              <article
                key={participant.identity}
                className={`overflow-hidden rounded-2xl bg-white shadow-sm ${
                  screenPublication
                    ? 'col-span-full'
                    : ''
                }`}
              >
                <div className={`relative overflow-hidden bg-slate-900 ${
                  screenPublication ? 'h-[75vh] min-h-[440px] max-h-[900px]' : 'aspect-video'
                }`}>
                  {videoPublication ? (
                    <MediaTrack track={videoPublication.track} video muted={isLocal} fit={screenPublication ? 'contain' : 'cover'} />
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm font-bold text-slate-300">
                      <VideoOff className="mr-2 h-5 w-5" /> ক্যামেরা বন্ধ
                    </div>
                  )}
                  {audioPublications.map((publication) => (
                    <MediaTrack key={publication.trackSid} track={publication.track} muted={isLocal} />
                  ))}
                </div>
                <footer className="flex min-h-14 items-center justify-between gap-3 border border-t-0 border-slate-200 px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate text-sm font-bold text-slate-800">
                      {participant.name || (isLocal ? user.name : participant.identity)}{isLocal ? ' (আপনি)' : ''}{screenPublication ? ' · স্ক্রিন শেয়ার' : ''}
                    </p>
                    {(raisedHands[participant.identity] || (isLocal && myHandRaised)) && (
                      <span title="হাত তুলেছেন" className="flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-1 text-[10px] font-black text-amber-900">
                        <Hand className="h-3 w-3" /> হাত তুলেছেন
                      </span>
                    )}
                  </div>
                  {isCurrentClassModerator && !isLocal && moderationParticipant && (
                    <div className="flex shrink-0 items-center gap-1">
                      {moderationControls.slice(0, 2).map(({ key, label, allowedIcon: AllowedIcon, blockedIcon: BlockedIcon }) => {
                        const allowed = moderationParticipant.permissions[key]
                        const Icon = allowed ? AllowedIcon : BlockedIcon
                        const permissions = {
                          ...moderationParticipant.permissions,
                          [key]: !allowed,
                        }
                        return (
                          <button
                            key={key}
                            type="button"
                            aria-label={`${label}: ${allowed ? 'অনুমোদিত' : 'বন্ধ'}`}
                            aria-pressed={allowed}
                            title={`${label}: ${allowed ? 'অনুমোদিত' : 'বন্ধ'}`}
                            disabled={isModerating}
                            onClick={() => updateParticipantPermissions(moderationParticipant, permissions)}
                            className={`rounded-lg p-2 transition disabled:cursor-wait disabled:opacity-50 ${
                              allowed
                                ? 'text-emerald-700 hover:bg-emerald-50'
                                : 'text-rose-700 hover:bg-rose-50'
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                          </button>
                        )
                      })}
                      <div className="relative">
                        <button
                          type="button"
                          aria-label="More participant controls"
                          aria-expanded={openModerationMenuId === participant.identity}
                          disabled={isModerating}
                          onClick={() => setOpenModerationMenuId((openId) => (
                            openId === participant.identity ? '' : participant.identity
                          ))}
                          className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 disabled:opacity-50"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                        {openModerationMenuId === participant.identity && (
                          <div className="absolute bottom-full right-0 z-20 mb-2 w-52 rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                            <button
                              type="button"
                              disabled={isModerating}
                              aria-pressed={screenAllowed}
                              onClick={() => updateParticipantPermissions(moderationParticipant, screenPermissions)}
                              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold hover:bg-slate-50 disabled:opacity-50 ${
                                screenAllowed ? 'text-emerald-800' : 'text-rose-800'
                              }`}
                            >
                              {screenAllowed
                                ? <ScreenAllowedIcon className="h-4 w-4" />
                                : <ScreenBlockedIcon className="h-4 w-4" />}
                              {screenControl.label}: {screenAllowed ? 'অনুমোদিত' : 'বন্ধ'}
                            </button>
                            <button
                              type="button"
                              disabled={isModerating}
                              onClick={() => resetParticipantPermissions(moderationParticipant)}
                              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              <RotateCcw className="h-4 w-4" /> সব media permission চালু করুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setOpenModerationMenuId('')}
                              className="mt-1 w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-slate-500 hover:bg-slate-50"
                            >
                              মেনু বন্ধ করুন
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </footer>
              </article>
            )
          })}
        </div>
        {!participants.length && <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500">অংশগ্রহণকারীরা যোগ দিলে এখানে দেখা যাবে।</div>}
        {createPortal(
          <div className="fixed bottom-4 left-1/2 z-[80]">
          {isCommentPanelOpen && (
            <section role="dialog" aria-modal="false" aria-label="Class comments" className="fixed bottom-24 right-0 flex h-[min(55vh,32rem)] w-[min(26rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-t-2xl rounded-b-none border border-slate-200 bg-white shadow-2xl sm:bottom-0">
              <header className="flex items-center justify-between bg-emerald-950 px-4 py-3 text-white">
                <div>
                  <h3 className="text-sm font-black">ক্লাসের Comment</h3>
                  <p className="text-[11px] text-emerald-200">শুধু এই live class-এর অংশগ্রহণকারীরা দেখবেন</p>
                </div>
                <button type="button" onClick={toggleCommentPanel} aria-label="Close comments" className="rounded-lg p-2 text-emerald-100 hover:bg-white/10">
                  <X className="h-4 w-4" />
                </button>
              </header>
              <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-3">
                {!classComments.length && <p className="py-8 text-center text-xs text-slate-500">এখনো কোনো comment নেই।</p>}
                {classComments.map((comment) => {
                  const isOwnComment = comment.senderId === userId
                  return (
                    <article key={comment.id} className={`max-w-[90%] rounded-xl px-3 py-2 ${
                      isOwnComment ? 'ml-auto bg-emerald-100 text-emerald-950' : 'bg-white text-slate-800 shadow-sm'
                    }`}>
                      <div className="mb-1 flex items-center justify-between gap-3">
                        <p className="truncate text-[11px] font-black">{isOwnComment ? 'আপনি' : comment.senderName}</p>
                        <time className="shrink-0 text-[10px] text-slate-500">
                          {new Date(comment.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </time>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-sm">{comment.text}</p>
                    </article>
                  )
                })}
                <div ref={commentEndRef} />
              </div>
              {commentError && <p role="alert" className="px-3 pt-2 text-xs font-semibold text-rose-700">{commentError}</p>}
              <form onSubmit={sendClassComment} className="flex items-end gap-2 border-t border-slate-200 bg-white p-3">
                <div className="min-w-0 flex-1">
                  <label htmlFor="live-class-comment" className="sr-only">Write a class comment</label>
                  <textarea
                    id="live-class-comment"
                    rows={2}
                    maxLength={MAX_COMMENT_LENGTH}
                    value={commentDraft}
                    onChange={(event) => setCommentDraft(event.target.value)}
                    placeholder="Comment লিখুন..."
                    className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <button type="submit" disabled={!commentDraft.trim() || isSendingComment} aria-label="Send comment" className="rounded-xl bg-emerald-800 p-3 text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50">
                  {isSendingComment ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </button>
              </form>
            </section>
          )}
          <div className="live-class-control-bar relative -translate-x-1/2 flex max-w-[calc(100vw-1rem)] items-center gap-1 overflow-x-auto rounded-2xl border border-white/10 bg-slate-950/95 p-2 text-white shadow-2xl backdrop-blur-md">
            <button type="button" onClick={toggleMicrophone} disabled={!mediaPermissions.canPublishMicrophone} title={!mediaPermissions.canPublishMicrophone ? 'শিক্ষক মাইক্রোফোন বন্ধ রেখেছেন' : undefined} className="flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50" aria-label={isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone'}>
              {isMicrophoneEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}<span className="hidden sm:inline">{isMicrophoneEnabled ? 'মাইক বন্ধ করুন' : 'মাইক চালু করুন'}</span>
            </button>
            <button type="button" onClick={toggleCamera} disabled={!mediaPermissions.canPublishCamera} title={!mediaPermissions.canPublishCamera ? 'শিক্ষক ক্যামেরা বন্ধ রেখেছেন' : undefined} className="flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50" aria-label={isCameraEnabled ? 'Turn camera off' : 'Turn camera on'}>
              {isCameraEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}<span className="hidden sm:inline">{isCameraEnabled ? 'ক্যামেরা বন্ধ করুন' : 'ক্যামেরা চালু করুন'}</span>
            </button>
            <button type="button" onClick={toggleScreenShare} disabled={!mediaPermissions.canPublishScreen} title={!mediaPermissions.canPublishScreen ? 'শিক্ষক স্ক্রিন শেয়ার বন্ধ রেখেছেন' : undefined} className="flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50" aria-label={isScreenShareEnabled ? 'Stop sharing screen' : 'Share screen'}>
              {isScreenShareEnabled ? <MonitorOff className="h-4 w-4" /> : <MonitorUp className="h-4 w-4" />}<span className="hidden sm:inline">{isScreenShareEnabled ? 'শেয়ার বন্ধ করুন' : 'স্ক্রিন শেয়ার'}</span>
            </button>
            <button type="button" onClick={toggleRaiseHand} aria-pressed={myHandRaised} title={myHandRaised ? 'হাত নামান' : 'হাত তুলুন'} className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition ${
              myHandRaised ? 'bg-amber-400 text-amber-950 hover:bg-amber-300' : 'hover:bg-white/10'
            }`} aria-label={myHandRaised ? 'Lower hand' : 'Raise hand'}>
              <Hand className="h-4 w-4" /><span className="hidden sm:inline">{myHandRaised ? 'হাত নামান' : 'হাত তুলুন'}</span>
            </button>
            <button type="button" onClick={toggleCommentPanel} aria-expanded={isCommentPanelOpen} aria-label={isCommentPanelOpen ? 'Close class comments' : 'Open class comments'} className={`relative flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-black transition ${
              isCommentPanelOpen ? 'bg-emerald-700 text-white' : 'hover:bg-white/10'
            }`}>
              <MessageCircle className="h-4 w-4" /><span className="hidden sm:inline">Comment</span>
            {unreadCommentCount > 0 && !isCommentPanelOpen && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white">
                {unreadCommentCount > 99 ? '99+' : unreadCommentCount}
              </span>
            )}
            </button>
            <button type="button" onClick={leaveRoom} title="ক্লাস ছাড়ুন" className="flex shrink-0 items-center gap-2 rounded-xl bg-rose-600 px-3 py-2.5 text-sm font-bold text-white transition hover:bg-rose-700">
              <PhoneOff className="h-4 w-4" /><span className="hidden sm:inline">ক্লাস ছাড়ুন</span>
            </button>
            {isStaff && canManage && (user?.role === 'admin' || currentClass.created_by === userId) && (
              <button type="button" onClick={() => endClass(currentClass)} title="ক্লাস শেষ করুন" className="flex shrink-0 items-center gap-2 rounded-xl border border-rose-300/40 px-3 py-2.5 text-sm font-bold text-rose-100 transition hover:bg-rose-500/20">
                <PhoneOff className="h-4 w-4" /><span className="hidden sm:inline">ক্লাস শেষ করুন</span>
              </button>
            )}
          </div>
          </div>,
          document.body,
        )}
      </section>
    )
  }

  return (
    <section className="space-y-6 animate-slide-in">
      <header className="rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-800 p-6 text-white shadow-sm md:p-8">
        <p className="text-xs font-black uppercase tracking-[0.18em] text-emerald-200">Live classrooms</p>
        <h2 className="mt-1 text-2xl font-black md:text-3xl">লাইভ ক্লাস</h2>
        <p className="mt-2 text-sm text-emerald-100">শিক্ষকের সাথে সরাসরি অডিও ও ভিডিও ক্লাসে যোগ দিন।</p>
      </header>
      {isStaff && canManage && (
        <form onSubmit={createClass} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[minmax(0,1fr)_minmax(12rem,0.7fr)_auto] md:items-end">
          <label className="space-y-1.5 text-xs font-bold text-slate-600">
            ক্লাসের নাম
            <input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="যেমন: Tajweed class" className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-emerald-500" />
          </label>
          <label className="space-y-1.5 text-xs font-bold text-slate-600">
            ব্যাচ
            <select required value={selectedBatch} onChange={(event) => setBatch(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none focus:border-emerald-500">
              {activeBatches.map((activeBatch) => <option key={activeBatch} value={activeBatch}>{activeBatch}</option>)}
            </select>
          </label>
          <button type="submit" disabled={creating || !activeBatches.length} className="flex items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 py-3 text-sm font-black text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50">
            {creating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} ক্লাস শুরু করুন
          </button>
          {!activeBatches.length && <p className="text-xs text-amber-700 md:col-span-3">ক্লাস শুরু করতে আগে Batch Configuration থেকে একটি active batch চালু করুন।</p>}
        </form>
      )}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-emerald-700" />
          <h3 className="font-black text-slate-900">চলমান ক্লাস</h3>
        </div>
        <button type="button" onClick={() => { setLoading(true); loadClasses() }} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">
          <RefreshCw className="h-4 w-4" /> রিফ্রেশ
        </button>
      </div>
      {loading ? (
        <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500">লাইভ ক্লাস লোড হচ্ছে...</div>
      ) : loadError ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-semibold text-rose-800">
          <p>{loadError}</p>
          <button type="button" onClick={() => { setLoading(true); loadClasses() }} className="mt-3 rounded-lg bg-white px-3 py-2 font-bold">আবার চেষ্টা করুন</button>
        </div>
      ) : classes.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {classes.map((liveClass) => (
            <article key={liveClass.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 text-xs font-bold text-rose-700"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" /> লাইভ · {liveClass.batch}</p>
                  <h4 className="mt-2 text-lg font-black text-slate-900">{liveClass.title}</h4>
                  <p className="mt-1 text-xs text-slate-500">{new Date(liveClass.created_at).toLocaleString()}</p>
                </div>
                <Video className="h-6 w-6 shrink-0 text-emerald-700" />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => joinClass(liveClass)} disabled={Boolean(joiningId)} className="flex items-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-50">
                  {joiningId === liveClass.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />} ক্লাসে যোগ দিন
                </button>
                {isStaff && canManage && (user?.role === 'admin' || liveClass.created_by === userId) && (
                  <button type="button" onClick={() => endClass(liveClass)} className="rounded-xl border border-rose-200 px-4 py-3 text-sm font-bold text-rose-700 hover:bg-rose-50">ক্লাস শেষ করুন</button>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">এখন কোনো চলমান লাইভ ক্লাস নেই।</div>
      )}
    </section>
  )
}

export default LiveClasses
