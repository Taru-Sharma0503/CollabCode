// Monaco colours matching the Graphite (dark) and Paper (light) UI palettes.
// Keep in step with the --syn-* and --c-* tokens in src/styles/tokens.css.
import { useTheme } from '../../context/ThemeContext';

export const COLLAB_THEME_DARK = 'collabcode-dark';
export const COLLAB_THEME_LIGHT = 'collabcode-light';

const PALETTES = {
  [COLLAB_THEME_DARK]: {
    base: 'vs-dark',
    syn: { comment: '6B6960', keyword: 'E0A85C', string: 'A9C47F', number: 'D98E73', type: '8FB8C9', delimiter: '9C998E' },
    ui: {
      bg: '#0F0F0D', fg: '#ECE9E1', line: '#1A1A17', accent: '#EBB13D', lineNo: '#4A4943', lineNoActive: '#9C998E',
      whitespace: '#2C2B27', guide: '#22221E', guideActive: '#3D3C36', widget: '#1A1A17', widgetBorder: '#3D3C36',
      selected: '#2C2B27', scroll: '#2C2B2780', scrollHover: '#3D3C36A0', added: '7BC47F', removed: 'E5655B'
    }
  },
  [COLLAB_THEME_LIGHT]: {
    base: 'vs',
    syn: { comment: '8A867A', keyword: 'A45F00', string: '4F7A28', number: 'B4512F', type: '2F6C8A', delimiter: '5C5950' },
    ui: {
      bg: '#FFFFFF', fg: '#1C1B17', line: '#F7F5EF', accent: '#B07A0C', lineNo: '#B8B3A5', lineNoActive: '#5C5950',
      whitespace: '#E2DED3', guide: '#EDEAE2', guideActive: '#CDC8BA', widget: '#FBFAF7', widgetBorder: '#CDC8BA',
      selected: '#ECE9E1', scroll: '#CDC8BA80', scrollHover: '#B8B3A5A0', added: '3D8B45', removed: 'C23F35'
    }
  }
};

function define(monaco, name) {
  const { base, syn, ui } = PALETTES[name];
  monaco.editor.defineTheme(name, {
    base,
    inherit: true,
    rules: [
      { token: 'comment', foreground: syn.comment, fontStyle: 'italic' },
      { token: 'keyword', foreground: syn.keyword },
      { token: 'string', foreground: syn.string },
      { token: 'number', foreground: syn.number },
      { token: 'type', foreground: syn.type },
      { token: 'delimiter', foreground: syn.delimiter },
      { token: 'tag', foreground: syn.keyword },
      { token: 'attribute.name', foreground: syn.type },
      { token: 'attribute.value', foreground: syn.string }
    ],
    colors: {
      'editor.background': ui.bg,
      'editor.foreground': ui.fg,
      'editor.lineHighlightBackground': ui.line,
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': `${ui.accent}33`,
      'editor.inactiveSelectionBackground': `${ui.accent}1A`,
      'editorCursor.foreground': ui.accent,
      'editorLineNumber.foreground': ui.lineNo,
      'editorLineNumber.activeForeground': ui.lineNoActive,
      'editorWhitespace.foreground': ui.whitespace,
      'editorIndentGuide.background': ui.guide,
      'editorIndentGuide.activeBackground': ui.guideActive,
      'editorGutter.background': ui.bg,
      'minimap.background': ui.bg,
      'scrollbarSlider.background': ui.scroll,
      'scrollbarSlider.hoverBackground': ui.scrollHover,
      'editorWidget.background': ui.widget,
      'editorWidget.border': ui.widgetBorder,
      'editorSuggestWidget.background': ui.widget,
      'editorSuggestWidget.border': ui.widgetBorder,
      'editorSuggestWidget.selectedBackground': ui.selected,
      'diffEditor.insertedTextBackground': `#${ui.added}26`,
      'diffEditor.removedTextBackground': `#${ui.removed}26`,
      'diffEditor.insertedLineBackground': `#${ui.added}14`,
      'diffEditor.removedLineBackground': `#${ui.removed}14`
    }
  });
}

// Pass as `beforeMount` to @monaco-editor/react components
export function defineCollabTheme(monaco) {
  define(monaco, COLLAB_THEME_DARK);
  define(monaco, COLLAB_THEME_LIGHT);
}

// Monaco theme name for the app's current appearance. Passing it as the
// `theme` prop makes the editor switch live when the user changes theme.
export function useCollabTheme() {
  const { theme } = useTheme();
  return theme === 'light' ? COLLAB_THEME_LIGHT : COLLAB_THEME_DARK;
}
