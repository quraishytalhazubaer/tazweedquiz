import { useEffect, useRef, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { supabase } from '../supabaseClient'

const decodeBase64Url = (value) => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0))
}

function PushNotificationSettings({ userId, onNotify }) {
  const [supported, setSupported] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const [permission, setPermission] = useState('default')
  const [working, setWorking] = useState(false)
  const onNotifyRef = useRef(onNotify)

  useEffect(() => {
    onNotifyRef.current = onNotify
  }, [onNotify])

  useEffect(() => {
    let active = true
    const checkSubscription = async () => {
      const isSupported = 'Notification' in window
        && 'serviceWorker' in navigator
        && 'PushManager' in window
      if (!active) return
      setSupported(isSupported)
      if (!isSupported) return

      setPermission(Notification.permission)
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (active) setSubscribed(Boolean(subscription))
    }

    checkSubscription().catch((error) => {
      console.error('Could not check browser push subscription:', error)
      if (active) onNotifyRef.current('Push notification-এর অবস্থা যাচাই করা যায়নি।', 'error')
    })

    return () => { active = false }
  }, [userId])

  const enableNotifications = async () => {
    const publicKey = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY
    if (!publicKey) {
      onNotify('Push চালু করা যায়নি: VITE_WEB_PUSH_PUBLIC_KEY সেট করা নেই।', 'error')
      return
    }

    setWorking(true)
    try {
      const nextPermission = await Notification.requestPermission()
      setPermission(nextPermission)
      if (nextPermission !== 'granted') {
        onNotify('Browser notification অনুমতি দেওয়া হয়নি। Browser settings থেকে অনুমতি দিন।', 'error')
        return
      }

      await navigator.serviceWorker.register('/sw.js')
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeBase64Url(publicKey),
      })
      const { error } = await supabase.from('push_subscriptions').upsert({
        user_id: userId,
        endpoint: subscription.endpoint,
        subscription: subscription.toJSON(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,endpoint' })
      if (error) {
        await subscription.unsubscribe()
        throw error
      }

      setSubscribed(true)
      onNotify('Assignment ও announcement-এর push notification চালু হয়েছে।', 'success')
    } catch (error) {
      console.error('Could not enable browser push notifications:', error)
      onNotify(`Push notification চালু করা যায়নি: ${error.message}`, 'error')
    } finally {
      setWorking(false)
    }
  }

  const disableNotifications = async () => {
    setWorking(true)
    try {
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) {
        const { error } = await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', userId)
          .eq('endpoint', subscription.endpoint)
        if (error) throw error
        await subscription.unsubscribe()
      }
      setSubscribed(false)
      onNotify('Push notification বন্ধ করা হয়েছে।', 'success')
    } catch (error) {
      console.error('Could not disable browser push notifications:', error)
      onNotify(`Push notification বন্ধ করা যায়নি: ${error.message}`, 'error')
    } finally {
      setWorking(false)
    }
  }

  if (!supported) {
    return (
      <p className="mb-5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        এই browser-এ push notification সমর্থিত নয়। Portal-এ লগইন করলে assignment ও announcement দেখতে পারবেন।
      </p>
    )
  }

  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-100 bg-white px-4 py-3">
      <p className="text-sm text-slate-700">
        {subscribed
          ? 'নতুন assignment ও announcement-এর browser notification চালু আছে।'
          : permission === 'denied'
            ? 'Browser settings-এ notification অনুমতি বন্ধ আছে।'
            : 'নতুন assignment ও announcement-এর browser notification পেতে চালু করুন।'}
      </p>
      {permission !== 'denied' && (
        <button
          type="button"
          disabled={working}
          onClick={subscribed ? disableNotifications : enableNotifications}
          className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
        >
          {subscribed ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          {working ? 'অপেক্ষা করুন...' : subscribed ? 'Push বন্ধ করুন' : 'Push চালু করুন'}
        </button>
      )}
    </div>
  )
}

export default PushNotificationSettings
