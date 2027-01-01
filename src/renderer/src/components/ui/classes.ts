/** Joins the class names that apply; `undefined` when none does, so no empty attribute is left. */
export const classes = (...names: (string | false | undefined)[]): string | undefined => names.filter(Boolean).join(' ') || undefined
