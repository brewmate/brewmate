import { readFileSync, writeFileSync } from 'node:fs'

/** Pastas que a pessoa adicionou e marcou como confiáveis. */
export class Projects {
  private folders: string[] = []

  constructor(private readonly file: string) {
    try {
      const saved: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (Array.isArray(saved)) this.folders = saved.filter((entry) => typeof entry === 'string')
    } catch {
      // Primeiro uso ou arquivo ilegível: começa vazio e volta a perguntar.
    }
  }

  list(): string[] {
    return this.folders
  }

  has(folder: string): boolean {
    return this.folders.includes(folder)
  }

  add(folder: string): void {
    this.folders = [...this.folders, folder]
    writeFileSync(this.file, JSON.stringify(this.folders, null, 2))
  }
}
