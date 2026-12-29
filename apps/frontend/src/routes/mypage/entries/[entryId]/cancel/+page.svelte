<script lang="ts">
  import {
    ENTRY_STATUS_LABELS,
    TOURNAMENT_TYPE_LABELS,
    entryAvailability,
  } from '@regional-quiz/shared';
  import EntryCancelForm from '$lib/components/EntryCancelForm.svelte';
  import FlashMessage from '$lib/components/ui/items/FlashMessage.svelte';
  import PageContainer from '$lib/components/layout/PageContainer.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import Card from '$lib/components/ui/atoms/Card.svelte';
  import Chip from '$lib/components/ui/atoms/Chip.svelte';
  import Link from '$lib/components/ui/atoms/Link.svelte';
  import Message from '$lib/components/ui/items/Message.svelte';
  import {ENTRY_STATUS_CHIP_VARIANT} from '$lib/entry-status';
  import {formatJstDateTime} from '$lib/jst-datetime';
  import type {PageProps} from './$types';

  const {data, form}: PageProps = $props();

  const entry = $derived(data.entry);
  const tournamentLabel = $derived(
    `${entry.tournament.name}(${TOURNAMENT_TYPE_LABELS[entry.tournament.type]})`,
  );
  // Whether the entry form would take this participant back right now. The
  // pause counts as well as the period (0039): promising a re-entry the
  // paused form then refuses would make cancelling look cheaper than it is.
  const availability = $derived(entryAvailability(entry.tournament));
  // The name the action last checked against, when it refused one: `load`
  // doesn't re-run after an enhanced `fail`, so `data` can still hold a name
  // the participant has since changed, which no input would ever match.
  const expectedName = $derived(form?.expectedName ?? entry.name);
</script>

<PageContainer>
  <PageHeader title="エントリーのキャンセル" />

  {#if form?.error}
    <FlashMessage kind="error">{form.error}</FlashMessage>
  {/if}

  <Card class="gap-6">
    <div class="flex flex-col gap-1">
      <h2 class="text-lg font-bold">{tournamentLabel}</h2>
      <!-- A div rather than a p: Chip renders a div, which a p can't hold. -->
      <div class="flex items-center gap-2 text-sm text-muted-foreground">
        ステータス:
        <Chip tone="soft" variant={ENTRY_STATUS_CHIP_VARIANT[entry.status]}>
          {ENTRY_STATUS_LABELS[entry.status]}
        </Chip>
      </div>
    </div>

    {#if entry.status === 'cancelled'}
      <!-- Reached from an old tab or a bookmark: nothing is left to do here
           but go back, so there is no form to fill in. -->
      <p class="text-sm">このエントリーはすでにキャンセルされています。</p>
      <div class="text-sm">
        <Link href="/mypage">マイページへ戻る</Link>
      </div>
    {:else}
      <Message variant="warning">
        <div class="flex flex-col gap-2 text-sm text-foreground">
          <p class="font-bold">キャンセルする前にご確認ください</p>
          <ul class="flex list-disc flex-col gap-1 pl-5 leading-relaxed">
            <li>キャンセルすると、マイページから元に戻すことはできません。</li>
            {#if entry.status === 'confirmed'}
              <li>
                空いた枠は、キャンセル待ちの方にすぐ繰り上がることがあります。
              </li>
            {:else if entry.status === 'waitlisted'}
              <li>
                キャンセル待ちの順番{entry.waitlistPosition === null
                  ? ''
                  : `(${entry.waitlistPosition}番目)`}は失われます。
              </li>
            {/if}
            {#if availability === 'open'}
              <li>
                もう一度参加するには、エントリーフォームから改めて申し込む必要があります。定員に達している場合は、キャンセル待ちになります。
              </li>
              <li>
                再エントリーできるのは、エントリー期間の終了({formatJstDateTime(
                  entry.tournament.entryClosesAt,
                )})までです。
              </li>
            {:else if availability === 'paused'}
              <li>
                現在、この大会のエントリー受付は一時停止中です。キャンセルすると、受付が再開されるまで再エントリーできません。
              </li>
            {:else if availability === 'upcoming'}
              <!-- Staff can move the opening later after entries exist, so a
                   live entry can sit before its own period: re-entry is still
                   possible, just not yet. -->
              <li>
                この大会のエントリー受付は{formatJstDateTime(
                  entry.tournament.entryOpensAt,
                )}に始まります。キャンセルすると、もう一度参加するには受付開始後にエントリーフォームから改めて申し込む必要があります。
              </li>
              {#if entry.tournament.entriesPaused}
                <li>
                  受付は一時停止の設定になっているため、受付開始の日時を過ぎても、再開されるまでは再エントリーできません。
                </li>
              {/if}
            {:else}
              <li>
                エントリー期間は終了しているため、キャンセルすると再びエントリーすることはできません。
              </li>
            {/if}
          </ul>
        </div>
      </Message>

      <!-- Keyed on the entry: the form seeds its field from `form`, and a
           navigation that only changes the route parameter keeps this page
           component (see #94). -->
      {#key entry.id}
        <EntryCancelForm
          name={expectedName}
          confirmName={form?.confirmName}
          confirmNameError={form?.confirmNameError}
        />
      {/key}
    {/if}
  </Card>
</PageContainer>
