import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type PushSubscriptionRecord = {
  user_id: string
  endpoint: string
  subscription: {
    endpoint: string
    keys: { auth: string; p256dh: string }
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})

const formatDeadline = (deadline: string | null) => {
  if (!deadline) return 'No deadline set'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(deadline))
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')
    const vapidSubject = Deno.env.get('VAPID_SUBJECT')
    if (!supabaseUrl || !serviceRoleKey) throw new Error('Supabase server credentials are not configured.')
    if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
      return json({ error: 'Web Push VAPID secrets are not configured.' }, 503)
    }

    const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
    if (!token) return json({ error: 'Authentication required.' }, 401)

    const adminClient = createClient(supabaseUrl, serviceRoleKey)
    const { data: authData, error: authError } = await adminClient.auth.getUser(token)
    if (authError || !authData.user) return json({ error: 'Invalid session.' }, 401)

    const { data: profile, error: profileError } = await adminClient
      .from('profiles')
      .select('role, approved, archived, teacher_permissions')
      .eq('id', authData.user.id)
      .single()
    if (profileError || !profile) return json({ error: 'Could not verify the account profile.' }, 403)
    const canManageAssignments = profile.role === 'admin'
      || (profile.role === 'teacher' && profile.teacher_permissions?.assignments?.edit === true)
    if (!profile.approved || profile.archived || !canManageAssignments) {
      return json({ error: 'Assignment edit permission required.' }, 403)
    }

    const body = await request.json()
    if (typeof body.assignmentId !== 'string' || !body.assignmentId) {
      return json({ error: 'A valid assignment ID is required.' }, 400)
    }

    const [{ data: assignment, error: assignmentError }, { data: targets, error: targetsError }] = await Promise.all([
      adminClient.from('assignments').select('title').eq('id', body.assignmentId).maybeSingle(),
      adminClient.from('assignment_batches').select('batch, due_at').eq('assignment_id', body.assignmentId),
    ])
    if (assignmentError || targetsError) throw new Error('Could not load assignment notification details.')
    if (!assignment || !targets?.length) return json({ error: 'Assignment or target batches were not found.' }, 404)

    const batches = [...new Set(targets.map((target) => target.batch))]
    const { data: students, error: studentsError } = await adminClient
      .from('profiles')
      .select('id, full_name, batch')
      .eq('role', 'student')
      .eq('approved', true)
      .eq('archived', false)
      .overlaps('batch', batches)
    if (studentsError) throw new Error('Could not load students in the assignment batches.')

    let subscriptions: PushSubscriptionRecord[] = []
    if (students?.length) {
      const studentIds = students.map((student) => student.id)
      const { data, error: subscriptionsError } = await adminClient
        .from('push_subscriptions')
        .select('user_id, endpoint, subscription')
        .in('user_id', studentIds)
      if (subscriptionsError) throw new Error('Could not load student push subscriptions.')
      subscriptions = (data || []) as PushSubscriptionRecord[]
    }

    const studentById = new Map((students || []).map((student) => [student.id, student]))
    const subscribers = [...new Set(subscriptions.map((subscription) => subscription.user_id))]
      .map((userId) => {
        const student = studentById.get(userId)
        return {
          id: userId,
          name: student?.full_name || 'নাম নেই',
          batches: (student?.batch || []).filter((batch: string) => batches.includes(batch)),
        }
      })
    const payloads = subscriptions.map((subscription) => {
      const studentBatches: string[] = studentById.get(subscription.user_id)?.batch || []
      const relevantTargets = targets.filter((target) => studentBatches.includes(target.batch))
      const deadlines = relevantTargets.map((target) => target.due_at).filter(Boolean).sort()
      const deadlineText = deadlines.length
        ? formatDeadline(deadlines[0])
        : formatDeadline(null)
      return {
        subscription,
        payload: JSON.stringify({
          title: 'নতুন Assignment প্রকাশিত',
          body: `${assignment.title} · জমার শেষ সময়: ${deadlineText}`,
          url: '/?studentPage=assignments',
        }),
      }
    })

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)
    const outcomes = await Promise.all(payloads.map(async ({ subscription, payload }) => {
      try {
        await webpush.sendNotification(subscription.subscription, payload)
        return { endpoint: subscription.endpoint, sent: true, expired: false }
      } catch (error) {
        const statusCode = Number((error as { statusCode?: number })?.statusCode)
        return {
          endpoint: subscription.endpoint,
          sent: false,
          expired: statusCode === 404 || statusCode === 410,
        }
      }
    }))

    const expiredEndpoints = outcomes.filter((outcome) => outcome.expired).map((outcome) => outcome.endpoint)
    if (expiredEndpoints.length) {
      const { error } = await adminClient.from('push_subscriptions').delete().in('endpoint', expiredEndpoints)
      if (error) console.error('Could not remove expired push subscriptions:', error.message)
    }

    const sent = outcomes.filter((outcome) => outcome.sent).length
    const failed = outcomes.filter((outcome) => !outcome.sent && !outcome.expired).length
    const { data: pushLog, error: pushLogError } = await adminClient
      .from('assignment_push_notifications')
      .insert({
        assignment_id: body.assignmentId,
        assignment_title: assignment.title,
        recipients: subscribers,
        sent,
        failed,
        subscribed: subscriptions.length,
      })
      .select('id, created_at')
      .single()
    if (pushLogError) throw new Error('Push notifications were processed, but their recipient history could not be saved.')

    return json({
      sent,
      failed,
      subscribed: subscriptions.length,
      subscribers,
      assignmentTitle: assignment.title,
      createdAt: pushLog.created_at,
    })
  } catch (error) {
    console.error('Assignment push delivery failed:', error)
    return json({ error: error instanceof Error ? error.message : 'Push delivery failed.' }, 500)
  }
})
