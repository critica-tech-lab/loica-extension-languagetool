import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { EditorState } from "prosemirror-state";
import { schema } from "prosemirror-schema-basic";
import { languagetoolPlugin, languagetoolPluginKey } from "../languagetool-plugin";
import { fakeView, installDom } from "./dom";

// Longer than the plugin's debounce, so each edit counts as a typing pause.
const PAUSE_MS = 600;

let restoreDom: () => void;
/** Content of every check sent, and the pending answers to them. */
let sent: string[];
let answers: Array<() => void>;

beforeEach(() => {
  restoreDom = installDom();
  sent = [];
  answers = [];
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).content);
    return new Promise<Response>((resolve) => {
      answers.push(() => resolve(Response.json({ matches: [] })));
    });
  }) as typeof fetch;
});

afterEach(() => restoreDom());

/** An editor with the plugin's view running, as ProseMirror would start it. */
function openEditor() {
  const plugin = languagetoolPlugin({ docId: "d" });
  const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.text("hola")])]);
  const view = fakeView(EditorState.create({ doc, plugins: [plugin] }));
  view.pluginViews.push(plugin.spec.view!(view as any));
  return view;
}

async function typeAndPause(view: ReturnType<typeof openEditor>, text: string) {
  view.dispatch(view.state.tr.insertText(text, view.state.doc.content.size - 1));
  await Bun.sleep(PAUSE_MS);
}

describe("check requests from a slow server", () => {
  test("waits for the answer, then sends only the latest text", async () => {
    const view = openEditor();
    await Bun.sleep(PAUSE_MS);

    await typeAndPause(view, " uno");
    await typeAndPause(view, " dos");
    expect(sent).toEqual(["hola"]);

    answers.shift()!();
    await Bun.sleep(10);
    expect(sent).toEqual(["hola", "hola uno dos"]);
    view.pluginViews[0].destroy();
  });

  test("ignores an answer for text that changed in flight", async () => {
    globalThis.fetch = (() =>
      new Promise<Response>((resolve) => {
        answers.push(() => resolve(Response.json({ matches: [{ offset: 0, length: 4, replacements: [] }] })));
      })) as unknown as typeof fetch;
    const view = openEditor();
    await Bun.sleep(PAUSE_MS);

    view.dispatch(view.state.tr.insertText("zz ", 1));
    answers.shift()!();
    await Bun.sleep(10);
    expect(languagetoolPluginKey.getState(view.state)!.find()).toHaveLength(0);
    view.pluginViews[0].destroy();
  });

  test("a closed editor sends nothing more", async () => {
    const view = openEditor();
    await Bun.sleep(PAUSE_MS);
    await typeAndPause(view, " uno");

    view.pluginViews[0].destroy();
    answers.shift()!();
    await Bun.sleep(10);
    expect(sent).toHaveLength(1);
  });
});
