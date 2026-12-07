import { useCallback, useEffect, useState } from 'react'
import { BellRing, Megaphone, Pencil, Plus, RefreshCw, X } from 'lucide-react'
import { supabase } from '../supabaseClient'

const emptyForm = { title: '', description: '', batches: [] }

const formatDate = (value) => new Intl.DateTimeFormat('bn-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(new Date(value))

function AnnouncementManagement({ canManage = false, activeBatches = [], userId, onNotify }) {
  const [announcements, setAnnouncements] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const loadAnnouncements = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('announcements')
      .select('id, title, description, batches, teacher_name, created_at, updated_at')
      .order('created_at', { ascending: false })
    if (error) {
      onNotify(`Announcement লোড করা যায়নি: ${error.message}`, 'error')
    } else {
      setAnnouncements(data || [])
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadAnnouncements() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadAnnouncements])

  const toggleBatch = (batch, checked) => {
    setForm((current) => ({
      ...current,
      batches: checked
        ? [...new Set([...current.batches, batch])]
        : current.batches.filter((selected) => selected !== batch),
    }))
  }

  const startEditing = (announcement) => {
    setEditingId(announcement.id)
    setForm({
      title: announcement.title,
      description: announcement.description,
      batches: announcement.batches || [],
    })
  }

  const cancelEditing = () => {
    setEditingId('')
    setForm(emptyForm)
  }

  const saveAnnouncement = async (event) => {
    event.preventDefault()
    const title = form.title.trim()
    const description = form.description.trim()
    if (!title || !description) {
      onNotify('Announcement-এর title ও description লিখুন।', 'error')
      return
    }
    if (!form.batches.length) {
      onNotify('Announcement-এর জন্য অন্তত একটি batch নির্বাচন করুন।', 'error')
      return
    }

    setSaving(true)
    try {
      const { data: saved, error: saveError } = editingId
        ? await supabase
          .from('announcements')
          .update({ title, description, batches: form.batches })
          .eq('id', editingId)
          .select('id')
          .single()
        : await supabase
          .from('announcements')
          .insert({ title, description, batches: form.batches, created_by: userId })
          .select('id')
          .single()

      if (saveError) throw saveError

      const wasEditing = Boolean(editingId)
      setEditingId('')
      setForm(emptyForm)
      await loadAnnouncements()

      let pushResult
      let pushError
      try {
        const pushResponse = await supabase.functions.invoke(
          'send-announcement-push',
          { body: { announcementId: saved.id } },
        )
        pushResult = pushResponse.data
        pushError = pushResponse.error
      } catch (error) {
        console.error('Announcement was saved, but push delivery could not be requested:', error)
        onNotify(`Announcement ${wasEditing ? 'আপডেট' : 'প্রকাশ'} হয়েছে, তবে push পাঠানো যায়নি: ${error.message || 'Unknown error.'}`, 'error')
        return
      }

      if (pushError || pushResult?.error) {
        const message = pushResult?.error || pushError?.message || 'Unknown push delivery error.'
        onNotify(`Announcement ${wasEditing ? 'আপডেট' : 'প্রকাশ'} হয়েছে, তবে push পাঠানো যায়নি: ${message}`, 'error')
      } else if (typeof pushResult?.subscribed !== 'number' || typeof pushResult?.sent !== 'number' || typeof pushResult?.failed !== 'number') {
        onNotify(`Announcement ${wasEditing ? 'আপডেট' : 'প্রকাশ'} হয়েছে, তবে push delivery-এর ফলাফল যাচাই করা যায়নি।`, 'error')
      } else if (pushResult.subscribed === 0) {
        onNotify(`Announcement ${wasEditing ? 'আপডেট' : 'প্রকাশ'} হয়েছে। নির্বাচিত batch-এর কোনো শিক্ষার্থী push চালু করেননি।`, 'success')
      } else if (pushResult.failed > 0) {
        onNotify(`Announcement ${wasEditing ? 'আপডেট' : 'প্রকাশ'} হয়েছে। ${pushResult.sent}টি push পাঠানো হয়েছে; ${pushResult.failed}টি ব্যর্থ।`, 'error')
      } else {
        onNotify(`Announcement ${wasEditing ? 'আপডেট' : 'প্রকাশ'} হয়েছে। ${pushResult.sent}টি push পাঠানো হয়েছে।`, 'success')
      }
    } catch (error) {
      console.error('Could not save announcement:', error)
      onNotify(`Announcement সংরক্ষণ করা যায়নি: ${error.message || 'Unknown error.'}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-5">
      <div className="rounded-3xl border border-emerald-100 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-800"><Megaphone className="h-5 w-5" /></div>
          <div>
            <h2 className="text-xl font-black text-slate-900">Announcements</h2>
            <p className="mt-1 text-sm text-slate-600">Batch নির্বাচন করে শিক্ষার্থীদের জন্য announcement প্রকাশ করুন।</p>
          </div>
        </div>

        {canManage && (
          <form onSubmit={saveAnnouncement} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-black text-slate-800">{editingId ? 'Announcement সম্পাদনা' : 'নতুন Announcement'}</h3>
              {editingId && (
                <button type="button" onClick={cancelEditing} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-600 hover:bg-white">
                  <X className="h-4 w-4" /> বাতিল
                </button>
              )}
            </div>
            <label className="block text-sm font-bold text-slate-700">
              Title
              <input
                value={form.title}
                onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                maxLength={160}
                required
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-normal outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              Description
              <textarea
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                maxLength={5000}
                rows={4}
                required
                className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-normal outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
            </label>
            <fieldset>
              <legend className="text-sm font-bold text-slate-700">Target batch</legend>
              {activeBatches.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {activeBatches.map((batch) => (
                    <label key={batch} className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold ${form.batches.includes(batch) ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-600'}`}>
                      <input type="checkbox" checked={form.batches.includes(batch)} onChange={(event) => toggleBatch(batch, event.target.checked)} />
                      {batch}
                    </label>
                  ))}
                </div>
              ) : <p className="mt-2 text-sm text-amber-700">কোনো active batch পাওয়া যায়নি।</p>}
            </fieldset>
            <button type="submit" disabled={saving || !activeBatches.length} className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-black text-white hover:bg-emerald-900 disabled:cursor-wait disabled:opacity-50">
              {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : editingId ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {saving ? 'সংরক্ষণ হচ্ছে...' : editingId ? 'আপডেট করুন' : 'প্রকাশ করুন'}
            </button>
          </form>
        )}
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-lg font-black text-slate-900">প্রকাশিত Announcement</h3>
          <button type="button" onClick={() => void loadAnnouncements()} disabled={loading} aria-label="Refresh announcements" className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
        {loading ? <p className="py-8 text-center text-sm text-slate-500">লোড হচ্ছে...</p>
          : announcements.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">এখনো কোনো announcement নেই।</p>
            : <div className="space-y-3">
              {announcements.map((announcement) => (
                <article key={announcement.id} className="rounded-2xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="break-words font-black text-slate-900">{announcement.title}</h4>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{announcement.description}</p>
                    </div>
                    {canManage && (
                      <button type="button" onClick={() => startEditing(announcement)} aria-label={`${announcement.title} সম্পাদনা`} className="shrink-0 rounded-lg border border-slate-200 p-2 text-slate-600 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800">
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-500">
                    <span>Batch: {(announcement.batches || []).join(', ')}</span>
                    <span>শিক্ষক: {announcement.teacher_name}</span>
                    <time dateTime={announcement.updated_at || announcement.created_at}>{formatDate(announcement.updated_at || announcement.created_at)}</time>
                  </div>
                </article>
              ))}
            </div>}
      </div>
      <p className="flex items-center gap-2 text-xs text-slate-500"><BellRing className="h-4 w-4" /> প্রকাশ বা সম্পাদনার পর push notification পাঠানো হবে।</p>
    </section>
  )
}

export default AnnouncementManagement
