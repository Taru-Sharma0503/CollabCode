// Editor colours matching the Graphite & Marigold UI
export function defineCollabTheme(monaco) {
  monaco.editor.defineTheme('collabcode-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6B6960', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'E0A85C' },
      { token: 'string', foreground: 'A9C47F' },
      { token: 'number', foreground: 'D98E73' },
      { token: 'type', foreground: '8FB8C9' },
      { token: 'delimiter', foreground: '9C998E' },
      { token: 'tag', foreground: 'E0A85C' },
      { token: 'attribute.name', foreground: '8FB8C9' },
      { token: 'attribute.value', foreground: 'A9C47F' }
    ],
    colors: {
      'editor.background': '#0F0F0D',
      'editor.foreground': '#ECE9E1',
      'editor.lineHighlightBackground': '#1A1A17',
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': '#EBB13D33',
      'editor.inactiveSelectionBackground': '#EBB13D1A',
      'editorCursor.foreground': '#EBB13D',
      'editorLineNumber.foreground': '#4A4943',
      'editorLineNumber.activeForeground': '#9C998E',
      'editorWhitespace.foreground': '#2C2B27',
      'editorIndentGuide.background': '#22221E',
      'editorIndentGuide.activeBackground': '#3D3C36',
      'editorGutter.background': '#0F0F0D',
      'minimap.background': '#0F0F0D',
      'scrollbarSlider.background': '#2C2B2780',
      'scrollbarSlider.hoverBackground': '#3D3C36A0',
      'editorWidget.background': '#1A1A17',
      'editorWidget.border': '#3D3C36',
      'editorSuggestWidget.background': '#1A1A17',
      'editorSuggestWidget.border': '#3D3C36',
      'editorSuggestWidget.selectedBackground': '#2C2B27',
      'diffEditor.insertedTextBackground': '#7BC47F26',
      'diffEditor.removedTextBackground': '#E5655B26',
      'diffEditor.insertedLineBackground': '#7BC47F14',
      'diffEditor.removedLineBackground': '#E5655B14'
    }
  });
}

export const COLLAB_THEME = 'collabcode-dark';
