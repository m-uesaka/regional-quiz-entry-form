// Server-rendered output, which is all a visitor with JS off ever gets. The
// cancel page's own `page.svelte.test.ts` covers the mounted form; this file
// is in the `server` project so nothing here can be satisfied by an effect.

import {render} from 'svelte/server';
import {describe, expect, it} from 'vitest';
import EntryCancelForm from './EntryCancelForm.svelte';

describe('EntryCancelForm (server-rendered)', () => {
  it('leaves the cancel button pressable, for the form action to check', () => {
    // Disabling it until the name matches takes a re-render, which only the
    // client bundle can do: a disabled button in this HTML would never come
    // back to life with JS off.
    const {body} = render(EntryCancelForm, {props: {name: '山田太郎'}});

    const button = body.match(/<button[^>]*>/)?.[0];
    expect(button).toBeDefined();
    expect(button).not.toMatch(/\sdisabled/);
  });

  it('posts to the page itself', () => {
    const {body} = render(EntryCancelForm, {props: {name: '山田太郎'}});

    expect(body).toMatch(/<form[^>]*method="POST"/);
    expect(body).not.toMatch(/<form[^>]*action=/);
  });

  it('puts back what a refused submission typed', () => {
    const {body} = render(EntryCancelForm, {
      props: {name: '山田太郎', confirmName: '山田花子'},
    });

    expect(body).toMatch(/<input[^>]*value="山田花子"/);
  });
});
