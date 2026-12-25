/** Onde os bots trabalham quando não há projeto: uma pasta por bot, com o id dele. */
export const BOT_FILES = 'bot-files'

export const isBotFolder = (path: string): boolean => /[\\/]bot-files[\\/][\da-f-]{36}$/.test(path)
