export interface IOwner {
  getOwnerId: () => Promise<string>
}
