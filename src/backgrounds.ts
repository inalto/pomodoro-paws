// CONTRACT (signatures). TODO(Task 6): at least 6 backgrounds, pure CSS (gradients/patterns), no image files.
export interface BackgroundDef {
  id: string;
  label: string;
  /** Default tint (#rrggbb) the user may override. */
  color: string;
  /** Returns CSS declarations for the full-page layer given a tint and the theme. */
  css(tint: string, dark: boolean): Record<string, string>;
}

export const BACKGROUNDS: BackgroundDef[] = [];

export function getBackground(_id: string): BackgroundDef { throw new Error('not implemented'); }
