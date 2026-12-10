import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Loader2, Save } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { parseAssignmentMark } from '../utils/assignmentMarks'

const SUBMISSION_BUCKET = 'assignment-submissions'

function StudentAssignmentModal({ student, canManage = false, onClose, onNotify, onMarksUpdated }) {
  const [assignments, setAssignments] = useState([])
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [fileUrls, setFileUrls] = useState({})
  const [fileErrors, setFileErrors] = useState({})
  const [markDrafts, setMarkDrafts] = useState({})
  const [savingAssignmentId, setSavingAssignmentId] = useState('')

  const loadAssignments = useCallback(async () => {
    try {
      if (!student.profileId || !student.batch) {
        throw new Error('Student profile or batch is unavailable.')
      }

      const { data: targets, error: targetError } = await supabase
        .from('assignment_batches')
        .select('assignment_id, batch, due_at')
        .eq('batch', student.batch)
      if (targetError) throw targetError

      const assignmentIds = [...new Set((targets || []).map((target) => target.assignment_id))]
      if (!assignmentIds.length) {
        setAssignments([])
        setSelectedAssignmentId('')
        return
      }

      const [assignmentResult, submissionResult] = await Promise.all([
        supabase.from('assignments').select('*').in('id', assignmentIds).order('created_at', { ascending: false }),
        supabase.from('assignment_submissions').select('*')
          .eq('profile_id', student.profileId)
          .eq('batch', student.batch)
          .in('assignment_id', assignmentIds),
      ])
      const error = assignmentResult.error || submissionResult.error
      if (error) throw error

      const studentSubmissions = submissionResult.data || []
      const submittedFiles = studentSubmissions.filter((submission) => (
        submission.submitted_at && submission.file_path
      ))
      if (submittedFiles.length) {
        const { data: signedFiles, error: signedUrlError } = await supabase.storage
          .from(SUBMISSION_BUCKET)
          .createSignedUrls(submittedFiles.map((submission) => submission.file_path), 3600)
        if (signedUrlError) {
          console.error('Failed to create student assignment preview URLs:', signedUrlError)
          onNotify(`শিক্ষার্থীর জমা দেওয়া PDF preview লোড করা যায়নি: ${signedUrlError.message}`, 'error')
          setFileErrors(Object.fromEntries(submittedFiles.map((submission) => [
            submission.file_path,
            signedUrlError.message,
          ])))
        } else {
          const urls = {}
          const errors = {}
          for (const signedFile of signedFiles || []) {
            if (signedFile.signedUrl) {
              urls[signedFile.path] = signedFile.signedUrl
            } else {
              errors[signedFile.path] = signedFile.error || 'Preview URL unavailable.'
            }
          }
          setFileUrls(urls)
          setFileErrors(errors)
          if (Object.keys(errors).length) {
            onNotify(`${Object.keys(errors).length}টি জমা দেওয়া PDF preview লোড করা যায়নি।`, 'error')
          }
        }
      }

      const loadedAssignments = (assignmentResult.data || []).map((assignment) => ({
        ...assignment,
        target: targets.find((target) => target.assignment_id === assignment.id),
        submission: studentSubmissions.find((submission) => submission.assignment_id === assignment.id),
      }))
      setAssignments(loadedAssignments)
      setSelectedAssignmentId((current) => (
        loadedAssignments.some((assignment) => assignment.id === current)
          ? current
          : loadedAssignments[0]?.id || ''
      ))
    } catch (error) {
      console.error('Failed to load student assignments from exam dashboard:', error)
      setLoadError(error.message || 'অ্যাসাইনমেন্ট লোড করা যায়নি।')
      onNotify(`অ্যাসাইনমেন্ট লোড করা যায়নি: ${error.message}`, 'error')
    } finally {
      setLoading(false)
    }
  }, [onNotify, student.batch, student.profileId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadAssignments() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadAssignments])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const saveMark = async (assignment) => {
    const submission = assignment.submission
    const mark = parseAssignmentMark(markDrafts[assignment.id] ?? submission?.marks)
    if (!submission?.submitted_at || mark === null) return

    setSavingAssignmentId(assignment.id)
    try {
      const { data, error } = await supabase
        .from('assignment_submissions')
        .update({ marks: mark })
        .eq('assignment_id', assignment.id)
        .eq('profile_id', student.profileId)
        .eq('batch', student.batch)
        .not('submitted_at', 'is', null)
        .select('marks')
        .maybeSingle()
      if (error) throw error
      if (!data) throw new Error('জমাটি পাওয়া যায়নি বা নম্বর দেওয়ার অনুমতি নেই।')

      setAssignments((current) => current.map((item) => (
        item.id === assignment.id
          ? { ...item, submission: { ...item.submission, marks: data.marks } }
          : item
      )))
      setMarkDrafts((current) => ({ ...current, [assignment.id]: String(data.marks) }))
      await onMarksUpdated?.()
      onNotify('অ্যাসাইনমেন্টের নম্বর সংরক্ষণ হয়েছে।', 'success')
    } catch (error) {
      onNotify(`অ্যাসাইনমেন্টের নম্বর সংরক্ষণ করা যায়নি: ${error.message}`, 'error')
    } finally {
      setSavingAssignmentId('')
    }
  }

  const selectedAssignment = assignments.find((assignment) => assignment.id === selectedAssignmentId)
    || assignments[0]
    || null
  const selectedSubmission = selectedAssignment?.submission
  const selectedMarkValue = selectedAssignment
    ? markDrafts[selectedAssignment.id] ?? (selectedSubmission?.marks ?? '')
    : ''

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-assignment-modal-title"
        className="flex max-h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        <header className="shrink-0 border-b border-slate-100 bg-white p-5 sm:p-6">
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)]">
            <div>
              <p className="text-xs font-black uppercase tracking-widest text-emerald-700">Student assignments</p>
              <h2 id="student-assignment-modal-title" className="mt-1 text-xl font-black text-slate-950">
                {student.userName || 'Student'}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {student.userId || '---'} · {student.batch || 'Batch unavailable'}
              </p>
            </div>
            {selectedAssignment && (
              <div className="text-left lg:ml-auto lg:w-full lg:max-w-2xl lg:text-right">
                {assignments.length > 1 ? (
                  <label className="ml-auto block max-w-full text-xs font-bold text-slate-600">
                    Assignment title
                    <select
                      value={selectedAssignment.id}
                      onChange={(event) => setSelectedAssignmentId(event.target.value)}
                      className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm font-black text-slate-900 lg:text-right"
                    >
                      {assignments.map((assignment) => (
                        <option key={assignment.id} value={assignment.id}>{assignment.title}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="text-sm font-black text-slate-900">{selectedAssignment.title}</p>
                )}
                <p className="mt-2 text-xs font-semibold text-slate-600">
                  জমার শেষ সময়: {selectedAssignment.target?.due_at
                    ? new Date(selectedAssignment.target.due_at).toLocaleString()
                    : 'নির্ধারিত নয়'}
                </p>
                <p className={`mt-1 text-xs font-bold ${selectedSubmission?.submitted_at ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {selectedSubmission?.submitted_at
                    ? `জমা হয়েছে: ${new Date(selectedSubmission.submitted_at).toLocaleString()}`
                    : 'জমা হয়েছে: এখনো জমা হয়নি'}
                </p>
              </div>
            )}
            {loading && (
              <p className="text-right text-xs font-semibold text-slate-500 lg:col-start-2">
                অ্যাসাইনমেন্ট লোড হচ্ছে...
              </p>
            )}
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm font-semibold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" /> অ্যাসাইনমেন্ট লোড হচ্ছে...
            </div>
          ) : loadError ? (
            <p className="rounded-xl bg-rose-50 p-4 text-sm font-semibold text-rose-700">{loadError}</p>
          ) : selectedAssignment ? (
            <article className="rounded-2xl border border-slate-200 p-4 sm:p-5">
              {selectedSubmission?.submitted_at && selectedSubmission.file_path ? (
                <>
                  <p className="mb-2 inline-flex items-center gap-2 text-xs font-bold text-slate-600">
                    <FileText className="h-4 w-4" /> শিক্ষার্থীর জমা দেওয়া PDF
                  </p>
                  {fileUrls[selectedSubmission.file_path] ? (
                    <iframe
                      title={`${selectedAssignment.title} submitted PDF`}
                      src={fileUrls[selectedSubmission.file_path]}
                      className="h-[calc(100dvh-14rem)] min-h-[480px] w-full rounded-xl border border-slate-200 bg-slate-50"
                    />
                  ) : (
                    <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
                      PDF preview পাওয়া যায়নি{fileErrors[selectedSubmission.file_path] ? `: ${fileErrors[selectedSubmission.file_path]}` : '।'}
                    </p>
                  )}
                </>
              ) : (
                <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-700">
                  {selectedSubmission?.file_path ? 'PDF সংরক্ষিত, এখনো জমা হয়নি' : 'এখনো কোনো PDF জমা হয়নি'}
                </p>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
                <p className="text-sm font-bold text-slate-700">
                  নম্বর / ৩: {selectedSubmission?.marks == null ? 'এখনো মূল্যায়ন হয়নি' : selectedSubmission.marks}
                </p>
                {canManage && selectedSubmission?.submitted_at && (
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600">
                    নম্বর
                    <input
                      type="number"
                      min="0"
                      max="3"
                      step="0.01"
                      value={selectedMarkValue}
                      onChange={(event) => setMarkDrafts((current) => ({ ...current, [selectedAssignment.id]: event.target.value }))}
                      aria-label={`${selectedAssignment.title}-এর নম্বর, ৩-এর মধ্যে`}
                      className="w-24 rounded-lg border border-slate-200 px-2 py-2 text-sm"
                    />
                  </label>
                )}
              </div>
            </article>
          ) : (
            <div className="py-12 text-center text-sm font-semibold text-slate-500">
              এই ব্যাচের জন্য কোনো অ্যাসাইনমেন্ট নেই।
            </div>
          )}
        </div>

        <footer className="flex shrink-0 justify-end gap-2 border-t border-slate-100 bg-white p-4 sm:px-6">
          <button
            type="button"
            onClick={() => selectedAssignment && saveMark(selectedAssignment)}
            disabled={
              !canManage
              || !selectedSubmission?.submitted_at
              || Boolean(savingAssignmentId)
              || parseAssignmentMark(selectedMarkValue) === null
            }
            className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {savingAssignmentId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            নম্বর সংরক্ষণ
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}

export default StudentAssignmentModal
