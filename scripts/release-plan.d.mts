export function planRelease(input: { tag: string; packageVersion: string; published: string[] }): {
  version: string;
  npmTag: string;
  liveLink: string;
};
