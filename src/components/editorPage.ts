// Remembers which page each editor belongs to, so blocks inside it (like an inline database)
// know the page they're shown in, e.g. to filter "tasks of this page".
const pageOf = new WeakMap<object, string>();
export const setEditorPage = (editor: object, pageId: string) => pageOf.set(editor, pageId);
export const editorPage = (editor: object) => pageOf.get(editor) ?? null;
