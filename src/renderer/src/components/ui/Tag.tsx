import type { ReactNode } from 'react'

/** A short note beside a name. */
export const Tag = ({ children }: { children: ReactNode }) => <span className="tag">{children}</span>
