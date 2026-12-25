import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isGateway } from '@brewmate/shared/gateways'
import type { ConnectedGateways, Gateway } from '@brewmate/contracts/types'
import { checkKey, parseAccess, type GatewayAccess } from './gateway'
import { t } from '@brewmate/shared/i18n'

/** O cofre do sistema; separado para esta classe não depender do Electron. */
export type Vault = {
  available: () => Promise<boolean>
  encrypt: (text: string) => Promise<Buffer>
  decrypt: (data: Buffer) => Promise<string>
}

type Saved = Partial<Record<Gateway, { key: string; plan?: string }>>

/** As chaves dos serviços conectados, cifradas em disco. */
export class Gateways {
  private readonly connected = new Map<Gateway, GatewayAccess>()
  /** Como está no arquivo, inclusive o que não deu para abrir. */
  private saved: Saved = {}

  constructor(
    private readonly file: string,
    private readonly vault: Vault,
    private readonly onChange: (gateways: ConnectedGateways) => void
  ) {}

  async load(): Promise<void> {
    try {
      this.saved = JSON.parse(readFileSync(this.file, 'utf8')) as Saved
    } catch {
      return
    }
    for (const [id, saved] of Object.entries(this.saved)) {
      if (!isGateway(id)) continue
      try {
        const key = await this.vault.decrypt(Buffer.from(saved.key, 'base64'))
        this.connected.set(id, parseAccess(id, key, saved.plan))
      } catch (error) {
        // A chave continua no disco: o cofre pode só estar bloqueado agora.
        console.error(`Could not open the key for ${id}`, error)
      }
    }
  }

  list(): ConnectedGateways {
    return Object.fromEntries(
      [...this.connected].map(([id, { key, plan }]) => [id, { hint: key.slice(-4), ...(plan && { plan }) }])
    )
  }

  /** Enquanto a conexão não muda, é sempre o mesmo objeto. */
  get(id: Gateway): GatewayAccess | undefined {
    return this.connected.get(id)
  }

  async connect(id: Gateway, key: unknown, plan: unknown): Promise<void> {
    const access = parseAccess(id, key, plan)
    if (!(await this.vault.available())) {
      throw new Error(t('The system keychain is not available, so I did not save the key.'))
    }
    await checkKey(access)
    const data = await this.vault.encrypt(access.key)
    this.write({ ...this.saved, [id]: { key: data.toString('base64'), plan: access.plan } })
    this.connected.set(id, access)
    this.onChange(this.list())
  }

  disconnect(id: Gateway): void {
    const { [id]: _, ...rest } = this.saved
    this.write(rest)
    this.connected.delete(id)
    this.onChange(this.list())
  }

  private write(saved: Saved): void {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(saved, null, 2), { mode: 0o600 })
    renameSync(`${this.file}.tmp`, this.file)
    this.saved = saved
  }
}
