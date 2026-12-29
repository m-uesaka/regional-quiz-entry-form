<!--
@component
The typed-name confirmation that cancels one entry, posting to the page's
default action. The participant types the name the entry was made under,
and the cancel button only becomes pressable once it matches (see
`$lib/cancel-challenge`).

Seeds its own `$state` from a rejected submission's echo, so the page renders
it inside `{#key}` on the entry (see "A seeded form lives in a child
component" in `apps/frontend/README.md`).
-->
<script lang="ts">
  import {untrack} from 'svelte';
  import {enhance} from '$app/forms';
  import TextField from '$lib/components/form/TextField.svelte';
  import Button, {buttonVariants} from '$lib/components/ui/atoms/Button.svelte';
  import {matchesCancelChallenge} from '$lib/cancel-challenge';
  import {Hydrated} from '$lib/hydrated.svelte';

  interface Props {
    /** The name the entry was made under: what has to be typed. */
    name: string;
    /** What a rejected submission came back with, to seed the field. */
    confirmName?: string;
    /** Why the typed name was refused. */
    confirmNameError?: string;
  }

  const {name, confirmName: seed, confirmNameError}: Props = $props();

  let confirmName = $state(untrack(() => seed ?? ''));
  let submitting = $state(false);

  const matches = $derived(matchesCancelChallenge(confirmName, name));

  // The button is disabled only once the page has hydrated: disabling it
  // until a match is a constraint only a re-render can lift, so in the
  // server's HTML (and with JS off) it stays pressable and the form action's
  // own check is what refuses a mismatch. See "A constraint that needs a
  // re-render doesn't belong in the server's HTML" in
  // `apps/frontend/README.md`.
  const hydrated = new Hydrated();
  const disabled = $derived(hydrated.current && (!matches || submitting));
</script>

<form
  method="POST"
  class="flex flex-col gap-6"
  use:enhance={() => {
    // Blocks a second press while the first is on its way.
    submitting = true;
    return async ({update}) => {
      await update();
      submitting = false;
    };
  }}
>
  <div class="flex flex-col gap-1.5">
    <TextField
      id="confirm-name"
      name="confirmName"
      label={`確認のため、エントリー時の氏名「${name}」を入力してください`}
      error={matches ? undefined : confirmNameError}
      errorRole="alert"
      aria-describedby="confirm-name-hint"
      autocomplete="off"
      autocapitalize="off"
      spellcheck={false}
      required
      bind:value={confirmName}
    />
    <p id="confirm-name-hint" class="text-sm text-muted-foreground">
      姓と名の間の空白はあってもなくてもかまいません。{#if hydrated.current}氏名が一致すると、キャンセルのボタンを押せるようになります。{/if}
    </p>
  </div>

  <!-- The way back comes first and is the solid primary one, so the safe
       choice is the one the eye lands on; the cancel button stays faded until
       the name matches. -->
  <div class="flex flex-wrap items-center gap-3">
    <a
      href="/mypage"
      class={buttonVariants({variant: 'primary', tone: 'solid', size: 'medium'})}
      >キャンセルせずにマイページへ戻る</a
    >
    <Button type="submit" variant="danger" tone="solid" size="medium" {disabled}>
      {submitting ? 'キャンセルしています…' : 'エントリーをキャンセルする'}
    </Button>
  </div>
</form>
