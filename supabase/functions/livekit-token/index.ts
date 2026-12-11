import { createClient } from 'npm:@supabase/supabase-js@2'
import { AccessToken, LiveKitAPI, TrackSource } from 'npm:livekit-server-sdk@2.20.2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})

type ParticipantMediaPermissions = {
  canPublishMicrophone: boolean
  canPublishCamera: boolean
  canPublishScreen: boolean
}

const readMediaPermissions = (record?: {
  can_publish_microphone?: boolean
  can_publish_camera?: boolean
  can_publish_screen?: boolean
  canPublishMicrophone?: boolean
  canPublishCamera?: boolean
  canPublishScreen?: boolean
} | null): ParticipantMediaPermissions => ({
  canPublishMicrophone: record?.can_publish_microphone ?? record?.canPublishMicrophone ?? true,
  canPublishCamera: record?.can_publish_camera ?? record?.canPublishCamera ?? true,
  canPublishScreen: record?.can_publish_screen ?? record?.canPublishScreen ?? true,
})

const getAllowedTrackSources = (permissions: ParticipantMediaPermissions): TrackSource[] => [
  ...(permissions.canPublishMicrophone ? [TrackSource.MICROPHONE] : []),
  ...(permissions.canPublishCamera ? [TrackSource.CAMERA] : []),
  ...(permissions.canPublishScreen ? [TrackSource.SCREEN_SHARE] : []),
]

const createRoomToken = async ({
  apiKey,
  apiSecret,
  identity,
  name,
  room,
  roomCreate = false,
  ttlSeconds = 4 * 60 * 60,
  canPublishSources,
}: {
  apiKey: string
  apiSecret: string
  identity: string
  name: string
  room: string
  roomCreate?: boolean
  ttlSeconds?: number
  canPublishSources?: TrackSource[]
}) => {
  const accessToken = new AccessToken(apiKey, apiSecret, {
    identity,
    name,
    ttl: ttlSeconds,
  })
  accessToken.addGrant(roomCreate
    ? { roomCreate: true }
    : {
      roomJoin: true,
      room,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      canPublishSources,
    })
  return await accessToken.toJwt()
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const livekitUrl = Deno.env.get('LIVEKIT_URL')
    const livekitApiKey = Deno.env.get('LIVEKIT_API_KEY')
    const livekitApiSecret = Deno.env.get('LIVEKIT_API_SECRET')
    if (!supabaseUrl || !serviceRoleKey) throw new Error('Supabase server credentials are not configured.')
    if (!livekitUrl || !livekitApiKey || !livekitApiSecret) {
      return json({ error: 'LiveKit server secrets are not configured.' }, 503)
    }

    const accessToken = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
    if (!accessToken) return json({ error: 'Authentication required.' }, 401)

    const adminClient = createClient(supabaseUrl, serviceRoleKey)
    const { data: authData, error: authError } = await adminClient.auth.getUser(accessToken)
    if (authError || !authData.user) return json({ error: 'Invalid session.' }, 401)

    let body
    try {
      body = await request.json()
    } catch {
      return json({ error: 'A valid JSON request body is required.' }, 400)
    }
    if (typeof body.classId !== 'string' || !body.classId) {
      return json({ error: 'A valid live class ID is required.' }, 400)
    }
    const action = body.action || 'join'
    if (!['join', 'end', 'roster', 'my_permissions', 'moderate'].includes(action)) {
      return json({ error: 'Unsupported live class action.' }, 400)
    }

    const [
      { data: profile, error: profileError },
      { data: liveClass, error: classError },
      { data: examConfig, error: configError },
    ] = await Promise.all([
      adminClient
        .from('profiles')
        .select('role, full_name, approved, archived, batch, teacher_permissions')
        .eq('id', authData.user.id)
        .single(),
      adminClient
        .from('live_classes')
        .select('id, batch, room_name, created_by, status')
        .eq('id', body.classId)
        .maybeSingle(),
      adminClient
        .from('exam_config')
        .select('active_batches')
        .limit(1)
        .maybeSingle(),
    ])
    if (profileError || !profile) return json({ error: 'Could not verify the account profile.' }, 403)
    if (classError) throw new Error('Could not load the live class.')
    if (configError) throw new Error('Could not verify active batches.')
    if (!liveClass) return json({ error: 'Live class not found.' }, 404)
    if (!profile.approved || profile.archived) return json({ error: 'An active approved account is required.' }, 403)

    const staffRole = profile.role === 'teacher' || profile.role === 'admin'
    const canViewLiveClasses = profile.role === 'admin'
      || (profile.role === 'teacher' && profile.teacher_permissions?.live_classes?.view === true)
    const canEditLiveClasses = profile.role === 'admin'
      || (profile.role === 'teacher' && profile.teacher_permissions?.live_classes?.edit === true)
    const canModerateClass = staffRole
      && canEditLiveClasses
      && (profile.role === 'admin' || liveClass.created_by === authData.user.id)
    const profileBatches = Array.isArray(profile.batch)
      ? profile.batch
      : typeof profile.batch === 'string' ? [profile.batch] : []
    const isAssignedStudent = profile.role === 'student' && profileBatches.includes(liveClass.batch)
    const canJoinAsStaff = staffRole
      && canViewLiveClasses
      && (profile.role === 'admin' || liveClass.created_by === authData.user.id)

    if (action === 'my_permissions') {
      if (liveClass.status !== 'active' || !isAssignedStudent) {
        return json({ error: 'You are not allowed to access this live class.' }, 403)
      }
      const { data: savedPermissions, error: permissionsError } = await adminClient
        .from('live_class_participant_permissions')
        .select('can_publish_microphone, can_publish_camera, can_publish_screen')
        .eq('live_class_id', liveClass.id)
        .eq('participant_id', authData.user.id)
        .maybeSingle()
      if (permissionsError) throw new Error('Could not load your live class permissions.')
      return json({ permissions: readMediaPermissions(savedPermissions) })
    }

    if (action === 'roster' || action === 'moderate') {
      if (!canModerateClass) return json({ error: 'Class moderator permission required.' }, 403)
      if (liveClass.status !== 'active') return json({ error: 'This live class is no longer active.' }, 404)

      const livekitHttpUrl = livekitUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/+$/, '')
      const livekitApi = new LiveKitAPI({
        host: livekitHttpUrl,
        apiKey: livekitApiKey,
        secret: livekitApiSecret,
      })
      const liveParticipants = await livekitApi.room.listParticipants(liveClass.room_name)

      if (action === 'roster') {
        const participantIds = liveParticipants.map(({ identity }) => identity)
        if (!participantIds.length) return json({ participants: [] })

        const { data: studentProfiles, error: studentsError } = await adminClient
          .from('profiles')
          .select('id, full_name, role, approved, archived, batch')
          .in('id', participantIds)
        if (studentsError) throw new Error('Could not load class participants.')
        const activeStudents = (studentProfiles || []).filter((student) => {
          const studentBatches = Array.isArray(student.batch)
            ? student.batch
            : typeof student.batch === 'string' ? [student.batch] : []
          return student.role === 'student'
            && student.approved
            && !student.archived
            && studentBatches.includes(liveClass.batch)
        })
        if (!activeStudents.length) return json({ participants: [] })

        const activeStudentIds = activeStudents.map(({ id }) => id)
        const { data: savedPermissions, error: permissionsError } = await adminClient
          .from('live_class_participant_permissions')
          .select('participant_id, can_publish_microphone, can_publish_camera, can_publish_screen')
          .eq('live_class_id', liveClass.id)
          .in('participant_id', activeStudentIds)
        if (permissionsError) throw new Error('Could not load participant permissions.')
        const permissionsByStudentId = new Map(
          (savedPermissions || []).map((record) => [record.participant_id, readMediaPermissions(record)]),
        )
        const namesByStudentId = new Map(activeStudents.map((student) => [student.id, student.full_name]))
        return json({
          participants: liveParticipants
            .filter(({ identity }) => activeStudentIds.includes(identity))
            .map((participant) => ({
              identity: participant.identity,
              name: namesByStudentId.get(participant.identity) || participant.name || 'শিক্ষার্থী',
              permissions: permissionsByStudentId.get(participant.identity) || readMediaPermissions(),
            })),
        })
      }

      if (typeof body.participantId !== 'string' || !body.participantId) {
        return json({ error: 'A participant ID is required.' }, 400)
      }
      const requestedPermissions = body.permissions
      if (!requestedPermissions || typeof requestedPermissions !== 'object'
        || typeof requestedPermissions.canPublishMicrophone !== 'boolean'
        || typeof requestedPermissions.canPublishCamera !== 'boolean'
        || typeof requestedPermissions.canPublishScreen !== 'boolean') {
        return json({ error: 'Valid microphone, camera, and screen permissions are required.' }, 400)
      }
      const target = liveParticipants.find(({ identity }) => identity === body.participantId)
      if (!target) return json({ error: 'The student is not currently in this class.' }, 404)

      const { data: targetProfile, error: targetProfileError } = await adminClient
        .from('profiles')
        .select('role, approved, archived, batch')
        .eq('id', body.participantId)
        .maybeSingle()
      if (targetProfileError) throw new Error('Could not verify the selected student.')
      const targetBatches = Array.isArray(targetProfile?.batch)
        ? targetProfile.batch
        : typeof targetProfile?.batch === 'string' ? [targetProfile.batch] : []
      if (!targetProfile
        || targetProfile.role !== 'student'
        || !targetProfile.approved
        || targetProfile.archived
        || !targetBatches.includes(liveClass.batch)) {
        return json({ error: 'Only an active student assigned to this class batch can be moderated.' }, 403)
      }

      const permissions = readMediaPermissions(requestedPermissions)
      const { data: previousRecord, error: previousRecordError } = await adminClient
        .from('live_class_participant_permissions')
        .select('can_publish_microphone, can_publish_camera, can_publish_screen, updated_by')
        .eq('live_class_id', liveClass.id)
        .eq('participant_id', body.participantId)
        .maybeSingle()
      if (previousRecordError) throw new Error('Could not load the current student permissions.')

      const { error: savePermissionsError } = await adminClient
        .from('live_class_participant_permissions')
        .upsert({
          live_class_id: liveClass.id,
          participant_id: body.participantId,
          can_publish_microphone: permissions.canPublishMicrophone,
          can_publish_camera: permissions.canPublishCamera,
          can_publish_screen: permissions.canPublishScreen,
          updated_by: authData.user.id,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'live_class_id,participant_id' })
      if (savePermissionsError) throw new Error('Could not save class media permissions.')

      const allowedSources = getAllowedTrackSources(permissions)
      try {
        await livekitApi.room.updateParticipant(liveClass.room_name, body.participantId, {
          permission: {
            canPublish: true,
            canSubscribe: true,
            canPublishData: true,
            canPublishSources: allowedSources,
          },
        })
        for (const track of target.tracks) {
          if (!allowedSources.includes(track.source) && !track.muted) {
            await livekitApi.room.mutePublishedTrack(
              liveClass.room_name,
              body.participantId,
              track.sid,
              true,
            )
          }
        }
      } catch (moderationError) {
        if (previousRecord) {
          const previousPermissions = readMediaPermissions(previousRecord)
          const { error: restorePermissionsError } = await adminClient
            .from('live_class_participant_permissions')
            .upsert({
              live_class_id: liveClass.id,
              participant_id: body.participantId,
              can_publish_microphone: previousPermissions.canPublishMicrophone,
              can_publish_camera: previousPermissions.canPublishCamera,
              can_publish_screen: previousPermissions.canPublishScreen,
              updated_by: previousRecord.updated_by,
            }, { onConflict: 'live_class_id,participant_id' })
          if (restorePermissionsError) {
            console.error('Could not roll back saved participant permissions:', restorePermissionsError.message)
          }
          try {
            await livekitApi.room.updateParticipant(liveClass.room_name, body.participantId, {
              permission: {
                canPublish: true,
                canSubscribe: true,
                canPublishData: true,
                canPublishSources: getAllowedTrackSources(previousPermissions),
              },
            })
          } catch (restoreLiveKitError) {
            console.error('Could not restore LiveKit participant permissions:', restoreLiveKitError)
          }
        } else {
          const { error: deletePermissionsError } = await adminClient
            .from('live_class_participant_permissions')
            .delete()
            .eq('live_class_id', liveClass.id)
            .eq('participant_id', body.participantId)
          if (deletePermissionsError) {
            console.error('Could not roll back participant permissions:', deletePermissionsError.message)
          }
          try {
            await livekitApi.room.updateParticipant(liveClass.room_name, body.participantId, {
              permission: {
                canPublish: true,
                canSubscribe: true,
                canPublishData: true,
                canPublishSources: getAllowedTrackSources(readMediaPermissions()),
              },
            })
          } catch (restoreLiveKitError) {
            console.error('Could not restore LiveKit participant permissions:', restoreLiveKitError)
          }
        }
        throw moderationError
      }
      return json({ participantId: body.participantId, permissions })
    }

    if (action === 'end') {
      const canEndClass = staffRole
        && canEditLiveClasses
        && (profile.role === 'admin' || liveClass.created_by === authData.user.id)
      if (!canEndClass) return json({ error: 'You are not allowed to end this live class.' }, 403)
      if (liveClass.status === 'ended') return json({ ended: true })

      const livekitHttpUrl = livekitUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/+$/, '')
      const livekitApi = new LiveKitAPI({
        host: livekitHttpUrl,
        apiKey: livekitApiKey,
        secret: livekitApiSecret,
      })
      await livekitApi.room.deleteRoom(liveClass.room_name)

      const { error: updateError } = await adminClient
        .from('live_classes')
        .update({ status: 'ended', ended_at: new Date().toISOString() })
        .eq('id', liveClass.id)
        .eq('status', 'active')
      if (updateError) throw new Error('The LiveKit room was closed, but the live class status could not be updated.')
      return json({ ended: true })
    }

    if (liveClass.status !== 'active') return json({ error: 'This live class is no longer active.' }, 404)
    if (!examConfig?.active_batches?.includes(liveClass.batch)) {
      return json({ error: 'This live class batch is no longer active.' }, 404)
    }
    if (!isAssignedStudent && !canJoinAsStaff) {
      return json({ error: 'You are not allowed to join this live class.' }, 403)
    }

    const { data: savedPermissions, error: permissionsError } = isAssignedStudent
      ? await adminClient
        .from('live_class_participant_permissions')
        .select('can_publish_microphone, can_publish_camera, can_publish_screen')
        .eq('live_class_id', liveClass.id)
        .eq('participant_id', authData.user.id)
        .maybeSingle()
      : { data: null, error: null }
    if (permissionsError) throw new Error('Could not load live class permissions.')
    const permissions = readMediaPermissions(savedPermissions)
    const token = await createRoomToken({
      apiKey: livekitApiKey,
      apiSecret: livekitApiSecret,
      identity: authData.user.id,
      name: profile.full_name || 'Participant',
      room: liveClass.room_name,
      canPublishSources: getAllowedTrackSources(permissions),
    })
    return json({ serverUrl: livekitUrl, token, permissions })
  } catch (error) {
    console.error('LiveKit token generation failed:', error)
    return json({ error: error instanceof Error ? error.message : 'Could not join the live class.' }, 500)
  }
})
