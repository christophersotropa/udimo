import { CloudError } from '../../cloud/projects.ts'

/** A readable message for something that went wrong talking to the cloud. */
export function messageOf(error: unknown): string {
  if (error instanceof CloudError) return error.message
  return 'Couldn’t reach the cloud. Check your connection.'
}
