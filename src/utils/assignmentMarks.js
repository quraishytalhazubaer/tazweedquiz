export const parseAssignmentMark = (value) => {
  if (value === '' || value == null) return null
  const mark = Number(value)
  return Number.isFinite(mark)
    && mark >= 0
    && mark <= 3
    && Math.abs(mark * 100 - Math.round(mark * 100)) < 1e-8
    ? mark
    : null
}
