/** A folder or a file of the tree, as a row of the list. */
export type Row = { path: string; name: string; depth: number; folder: boolean }

type Folder = { folders: Map<string, Folder>; files: string[] }

export function treeOf(files: string[]): Folder {
  const root: Folder = { folders: new Map(), files: [] }
  for (const path of files) {
    const parts = path.split('/')
    const name = parts.pop()!
    let folder = root
    for (const part of parts) {
      let next = folder.folders.get(part)
      if (!next) folder.folders.set(part, (next = { folders: new Map(), files: [] }))
      folder = next
    }
    folder.files.push(name)
  }
  return root
}

const { compare } = new Intl.Collator(undefined, { numeric: true })

/** What is in sight with these folders open: in each one, the folders and then the files. */
export function rowsOf(root: Folder, open: ReadonlySet<string>): Row[] {
  const rows: Row[] = []
  const walk = ({ folders, files }: Folder, parent: string, depth: number) => {
    for (const name of [...folders.keys()].sort(compare)) {
      const path = parent + name
      rows.push({ path, name, depth, folder: true })
      if (open.has(path)) walk(folders.get(name)!, `${path}/`, depth + 1)
    }
    for (const name of files.sort(compare)) rows.push({ path: parent + name, name, depth, folder: false })
  }
  walk(root, '', 0)
  return rows
}
