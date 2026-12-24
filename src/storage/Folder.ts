export type BookshelfFolder = {
  id: string
  ownerId?: string
  parentId: string | null
  name: string
  sortOrder: number
  createDate?: number
  updateDate?: number
  serverTime?: Date | string | null
}
