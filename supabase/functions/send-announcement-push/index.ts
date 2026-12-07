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
    const canManageAnnouncements = profile.role === 'admin'
      || (profile.role === 'teacher' && profile.teacher_permissions?.announcements?.edit === true)
    if (!profile.approved || profile.archived || !canManageAnnouncements) {
      return json({ error: 'Announcement edit permission required.' }, 403)
    }

    let body
    try {
      body = await request.json()
    } catch {
      return json({ error: 'A valid JSON request body is required.' }, 400)
    }
    if (!body || typeof body !== 'object'
      || !('announcementId' in body)
      || typeof body.announcementId !== 'string'
      || !body.announcementId) {
      return json({ error: 'A valid announcement ID is required.' }, 400)
    }

    const { data: announcement, error: announcementError } = await adminClient
      .from('announcements')
      .select('title, description, batches')
      .eq('id', body.announcementId)
      .maybeSingle()
    if (announcementError) throw new Error('Could not load announcement details.')
    if (!announcement || !announcement.batches?.length) {
      return json({ error: 'Announcement or target batches were not found.' }, 404)
    }

    const { data: students, error: studentsError } = await adminClient
      .from('profiles')
      .select('id, batch')
      .eq('role', 'student')
      .eq('approved', true)
      .eq('archived', false)
      .overlaps('batch', announcement.batches)
    if (studentsError) throw new Error('Could not load students in the announcement batches.')

    let subscriptions: PushSubscriptionRecord[] = []
    if (students?.length) {
      const { data, error: subscriptionsError } = await adminClient
        .from('push_subscriptions')
        .select('user_id, endpoint, subscription')
        .in('user_id', students.map((student) => student.id))
      if (subscriptionsError) throw new Error('Could not load student push subscriptions.')
      subscriptions = (data || []) as PushSubscriptionRecord[]
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)
    const payload = JSON.stringify({
      title: announcement.title,
      body: announcement.description.slice(0, 240),
      url: '/?showAnnouncements=true',
    })
    const outcomes = await Promise.all(subscriptions.map(async (subscription) => {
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

    return json({
      sent: outcomes.filter((outcome) => outcome.sent).length,
      failed: outcomes.filter((outcome) => !outcome.sent && !outcome.expired).length,
      subscribed: subscriptions.length,
    })
  } catch (error) {
    console.error('Announcement push delivery failed:', error)
    return json({ error: error instanceof Error ? error.message : 'Push delivery failed.' }, 500)
  }
})
