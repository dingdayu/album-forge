export const VIDEO_EXTENSIONS = ['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi'] as const;

const VIDEO_EXTENSION_SET = new Set<string>(VIDEO_EXTENSIONS);

export function isVideoFilename(filename: string): boolean {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 && VIDEO_EXTENSION_SET.has(filename.slice(dot).toLowerCase());
}

export const VIDEO_ACCEPT =
  'video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-msvideo,.mp4,.mov,.m4v,.webm,.mkv,.avi';
