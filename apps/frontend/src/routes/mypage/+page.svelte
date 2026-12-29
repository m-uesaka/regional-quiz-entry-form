<script lang="ts">
  import {
    ENTRY_STATUS_LABELS,
    TOURNAMENT_TYPE_LABELS,
    isEditableEntryStatus,
    entryAvailability,
    isEntryEditable,
  } from '@regional-quiz/shared';
  import PageContainer from '$lib/components/layout/PageContainer.svelte';
  import PageHeader from '$lib/components/layout/PageHeader.svelte';
  import {buttonVariants} from '$lib/components/ui/atoms/Button.svelte';
  import Card from '$lib/components/ui/atoms/Card.svelte';
  import Chip from '$lib/components/ui/atoms/Chip.svelte';
  import Link from '$lib/components/ui/atoms/Link.svelte';
  import Separator from '$lib/components/ui/atoms/Separator.svelte';
  import FlashMessage from '$lib/components/ui/items/FlashMessage.svelte';
  import {ENTRY_STATUS_CHIP_VARIANT} from '$lib/entry-status';
  import {formatJstDateTime} from '$lib/jst-datetime';
  import {tournamentEntryFormPath} from '$lib/portal';
  import type {PageProps} from './$types';

  const {data}: PageProps = $props();
</script>

<PageContainer>
  <PageHeader title="マイページ" />

  {#if data.cancelledEntry}
    {@const cancelled = data.cancelledEntry}
    <!-- Re-entry is only offered while the form would take it: a paused
         tournament (0039) refuses entries within its period, so it gets no
         link, only when re-entry becomes possible again. -->
    {@const availability = entryAvailability(cancelled.tournament)}
    <FlashMessage kind="success">
      {cancelled.tournament.name}({TOURNAMENT_TYPE_LABELS[
        cancelled.tournament.type
      ]})のエントリーをキャンセルしました。
      {#if availability === 'open'}
        {formatJstDateTime(cancelled.tournament.entryClosesAt)}までは、<Link
          href={tournamentEntryFormPath(
            cancelled.tournament.regionSlug,
            cancelled.tournament.type,
          )}>エントリーフォーム</Link
        >から改めて申し込むこともできます(定員に達している場合はキャンセル待ちになります)。
      {:else if availability === 'paused'}
        この大会のエントリー受付は現在一時停止中のため、再エントリーできるのは受付が再開されてからです。
      {/if}
    </FlashMessage>
  {/if}

  {#each data.entries as entry (entry.id)}
    <section>
      <Card class="gap-4">
        <div class="flex flex-col gap-1">
          <h2 class="text-lg font-bold">
            {entry.tournament.name}({TOURNAMENT_TYPE_LABELS[entry.tournament.type]})
          </h2>
          <!-- A div rather than a p: Chip renders a div, which a p can't hold. -->
          <div class="flex items-center gap-2 text-sm text-muted-foreground">
            ステータス:
            <Chip tone="soft" variant={ENTRY_STATUS_CHIP_VARIANT[entry.status]}>
              {ENTRY_STATUS_LABELS[entry.status]}
            </Chip>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <!-- The edit API refuses cancelled entries and closed entry periods, so
               the link is only offered where it would actually work. The two
               reasons are told apart here (as on the edit page) because a
               cancelled entry can still sit inside an open entry period. -->
          {#if isEntryEditable(entry)}
            <a
              href={`/mypage/entries/${entry.id}/edit`}
              class={buttonVariants({
                variant: 'primary',
                tone: 'solid',
                size: 'small',
              })}>編集する</a
            >
          {:else if !isEditableEntryStatus(entry.status)}
            <p class="text-sm text-muted-foreground">
              キャンセル済みのエントリーは編集できません
            </p>
          {:else}
            <p class="text-sm text-muted-foreground">編集期間は終了しました</p>
          {/if}
        </div>
        <!-- Unlike editing, cancelling stays available after the entry period
             closes: a participant who can no longer take part should still be
             able to free their seat for the waitlist. Only an already-cancelled
             entry has nothing left to cancel.

             It is a link to a page of its own rather than a button here: the
             page spells out what cancelling costs and asks for the entry's
             name before anything happens, which a dialog put up by script
             could not do before hydration. It sits on its own row, below a
             rule and away from 編集する, so a tap meant for one can't land on
             the other. -->
        {#if entry.status !== 'cancelled'}
          <Separator />
          <div class="text-sm">
            <Link href={`/mypage/entries/${entry.id}/cancel`} variant="secondary"
              >エントリーのキャンセル手続きへ</Link
            >
          </div>
        {/if}
      </Card>
    </section>
  {/each}
</PageContainer>
