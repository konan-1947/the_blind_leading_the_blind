// Message queue type definitions

export interface QueuedMessage {
  id: string
  content: string
  timestamp: number
  /** Sent with the instruction to split the work into sub sessions */
  split?: boolean
}

export interface MessageQueueState {
  queuedMessages: QueuedMessage[]
}