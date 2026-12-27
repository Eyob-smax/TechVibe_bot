interface Chat {
  id: number;
  username?: string;
}

/** Whether a chat is the one in CHANNEL_ID, given as @name or a numeric id. */
export const isChannel = (channelId: string, chat: Chat): boolean =>
  channelId === String(chat.id) ||
  (chat.username !== undefined &&
    channelId.toLowerCase() === `@${chat.username.toLowerCase()}`);
