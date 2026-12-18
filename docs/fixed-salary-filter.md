# Fixed annual salary filter

The search minimum is the visitor’s submitted **gross annual fixed pay**, not a
salary mentioned in the CV. Admission compares the upper fixed annual bound,
including equality. For example, a 45,000 € minimum admits a 40,000–47,000 € fixed
range; 42,000 € fixed plus an 8,000 € bonus does not satisfy it.

Keep the bounded original label from the source separately from the normalized
annual bounds. Explicit monthly salaries are annualized using the published number
of months when provided. Estimates, rates per day, fixed-price assignments, and
amounts that cannot be established as fixed annual salary have no qualifying
bound. They are still eligible on salary grounds when no minimum is selected.
The original wording allows the interface to preserve the published range or
unit without calling a daily rate an annual salary.

A refresh of the same source offer updates its whole salary observation if an
explicit label is present, including clearing a formerly known fixed salary if
the source now only publishes an estimate. A missing label does not erase the
previous observation. Existing rows acquire labels when re-observed; the nullable
migration does not fabricate label text or change already persisted bounds.
