import { defineTheme } from '@astryxdesign/core/theme';
import { chocolateTheme } from '@astryxdesign/theme-chocolate/built';

/**
 * A neutral backdrop for judging photo colour. Only the canvas region mounts
 * this theme; the rest of the studio keeps the chocolate surfaces.
 */
export const designerCanvasTheme = defineTheme({
  name: 'designer-canvas',
  extends: chocolateTheme,
  tokens: {
    // The stage follows the app mode; the page is a print surface and stays
    // light in both modes so photo colour and frame guides are judged on paper.
    '--color-background-muted': ['#d8d6d1', '#242321'],
    '--color-background-card': ['#fffdf8', '#fffdf8'],
    '--color-border': ['#c4ac95', '#c4ac95'],
    '--color-border-emphasized': ['#8a735c', '#8a735c'],
    '--color-icon-secondary': ['#6f6254', '#6f6254'],
  },
});
