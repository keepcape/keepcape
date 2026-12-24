export const hasOfficialCloudFile = (resource: Pick<{ remoteResourceId?: string }, 'remoteResourceId'>) =>
  Boolean(resource.remoteResourceId?.trim())
