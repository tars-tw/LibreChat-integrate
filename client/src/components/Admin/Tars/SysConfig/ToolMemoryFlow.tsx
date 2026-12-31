import { useState } from 'react';
import { Button, Chip, disclosureChevronVariants } from '@librechat/client';
import {
  ArrowDown,
  BookOpen,
  ChevronDown,
  RefreshCw,
  Search,
  Sparkles,
  Workflow,
} from 'lucide-react';
import type { TTarsToolMemorySettings } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const formatCount = (value: number): string => (Number.isFinite(value) ? String(value) : '—');

function FlowConnector() {
  return (
    <div className="flex justify-center py-0.5" aria-hidden="true">
      <div className="flex flex-col items-center">
        <span className="bg-border-medium h-2 w-px" />
        <ArrowDown className="text-text-tertiary -mt-0.5 size-3.5" />
      </div>
    </div>
  );
}

function StepNumber({ index }: { index: number }) {
  return (
    <span
      aria-hidden="true"
      className="bg-surface-tertiary text-text-secondary inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums"
    >
      {index}
    </span>
  );
}

/**
 * Responsive architecture flow guide paired with the Tool Memory settings form:
 * sticky on the right beside settings on `xl+` viewports, and collapsed by default
 * above settings on narrower screens so primary controls stay immediately reachable.
 */
export default function ToolMemoryFlow({ form }: { form: TTarsToolMemorySettings }) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);

  const threshold = formatCount(form.tool_count_threshold);
  const maxTools = formatCount(form.max_initial_tools);
  const timeoutMs = formatCount(form.recommend_timeout_ms);
  const loadAll = formatCount(form.load_all_after_searches);
  const showShadowNote = form.enabled && form.shadow_mode;

  return (
    <aside
      aria-labelledby="tool-memory-flow-heading"
      className="order-1 xl:sticky xl:top-4 xl:order-2"
    >
      <section className="border-border-light bg-surface-secondary/30 rounded-xl border">
        <header
          className={cn(
            'border-border-light flex items-center justify-between gap-3 px-5 py-4',
            open ? 'border-b' : 'xl:border-b',
          )}
        >
          <div className="min-w-0 flex-1">
            <h2
              id="tool-memory-flow-heading"
              className="text-text-primary flex items-center gap-2 text-base font-medium"
            >
              <Workflow className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
              <span>{localize('com_ui_tars_tool_memory_flow_title')}</span>
            </h2>
            <p className="text-text-secondary mt-1 text-xs leading-relaxed">
              {localize('com_ui_tars_tool_memory_flow_desc')}
            </p>
          </div>
          <Button
            type="button"
            variant="quiet"
            size="sm"
            aria-expanded={open}
            aria-controls="tool-memory-flow-body"
            onClick={() => setOpen((prev) => !prev)}
            className="shrink-0 xl:hidden"
          >
            <span>
              {localize(
                open
                  ? 'com_ui_tars_tool_memory_flow_collapse'
                  : 'com_ui_tars_tool_memory_flow_expand',
              )}
            </span>
            <ChevronDown
              className={disclosureChevronVariants({
                expanded: open,
                className: 'ms-1 size-4 shrink-0',
              })}
              aria-hidden="true"
            />
          </Button>
        </header>

        <div id="tool-memory-flow-body" className={cn('p-4', open ? 'block' : 'hidden xl:block')}>
          {!form.enabled && (
            <p className="border-border-light bg-surface-primary text-text-secondary mb-3 rounded-lg border px-3 py-2 text-xs leading-relaxed">
              {localize('com_ui_tars_tool_memory_flow_disabled_note')}
            </p>
          )}

          <ol className={cn('transition-opacity', !form.enabled && 'opacity-60')}>
            {/* Stage 1: First substantive turn — personal SOP match + semantic tool filter */}
            <li>
              <div className="border-border-light bg-surface-primary rounded-lg border p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StepNumber index={1} />
                    <h3 className="text-text-primary text-sm font-medium">
                      {localize('com_ui_tars_tool_memory_flow_step1_title')}
                    </h3>
                  </div>
                  <span className="text-text-tertiary text-xs tabular-nums">
                    {localize('com_ui_tars_tool_memory_flow_step1_timeout', { ms: timeoutMs })}
                  </span>
                </div>

                <div className="mt-3 space-y-2">
                  <div className="border-border-light bg-surface-secondary/50 rounded-md border px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-text-primary inline-flex items-center gap-1.5 text-xs font-medium">
                        <BookOpen
                          className="text-text-secondary size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        {localize('com_ui_tars_tool_memory_flow_sop_title')}
                      </span>
                      <span className="text-text-tertiary text-xs">
                        {localize('com_ui_tars_tool_memory_flow_sop_scope')}
                      </span>
                    </div>
                    <p className="text-text-secondary mt-1 text-xs leading-relaxed">
                      {localize('com_ui_tars_tool_memory_flow_sop_desc')}
                    </p>
                  </div>

                  <div className="border-border-light bg-surface-secondary/50 rounded-md border px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-text-primary inline-flex items-center gap-1.5 text-xs font-medium">
                        <Search
                          className="text-text-secondary size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        {localize('com_ui_tars_tool_memory_flow_search_title')}
                      </span>
                      <span className="text-text-tertiary text-xs tabular-nums">
                        {localize('com_ui_tars_tool_memory_flow_search_scope', { threshold })}
                      </span>
                    </div>
                    <p className="text-text-secondary mt-1 text-xs leading-relaxed">
                      {localize('com_ui_tars_tool_memory_flow_search_desc', { max: maxTools })}
                    </p>
                    {showShadowNote && (
                      <div className="mt-2">
                        <Chip tone="warning" shape="theme">
                          {localize('com_ui_tars_tool_memory_flow_shadow_note')}
                        </Chip>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </li>

            {/* Stage 2: Mid-turn on-demand search & safety fallback */}
            <li>
              <FlowConnector />
              <div className="border-border-light bg-surface-primary rounded-lg border p-3.5">
                <div className="flex items-center gap-2">
                  <StepNumber index={2} />
                  <h3 className="text-text-primary text-sm font-medium">
                    {localize('com_ui_tars_tool_memory_flow_step2_title')}
                  </h3>
                </div>
                <p className="text-text-secondary mt-2 text-xs leading-relaxed">
                  {localize('com_ui_tars_tool_memory_flow_step2_desc', { attempts: loadAll })}
                </p>
                <p className="text-text-tertiary mt-1.5 text-xs leading-relaxed">
                  {localize('com_ui_tars_tool_memory_flow_step2_cache')}
                </p>
              </div>
            </li>

            {/* Stage 3: Post-turn background personal SOP distillation */}
            <li>
              <FlowConnector />
              <div className="border-border-light bg-surface-primary rounded-lg border p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StepNumber index={3} />
                    <h3 className="text-text-primary text-sm font-medium">
                      {localize('com_ui_tars_tool_memory_flow_step3_title')}
                    </h3>
                  </div>
                  <span className="text-text-tertiary inline-flex items-center gap-1 text-xs">
                    <Sparkles className="size-3 shrink-0" aria-hidden="true" />
                    {localize('com_ui_tars_tool_memory_flow_step3_badge')}
                  </span>
                </div>
                <p className="text-text-secondary mt-2 text-xs leading-relaxed">
                  {localize('com_ui_tars_tool_memory_flow_step3_desc')}
                </p>
                <p className="text-text-tertiary mt-2 flex items-center gap-1.5 text-xs leading-relaxed">
                  <RefreshCw className="size-3 shrink-0" aria-hidden="true" />
                  <span>{localize('com_ui_tars_tool_memory_flow_loop_note')}</span>
                </p>
              </div>
            </li>
          </ol>
        </div>
      </section>
    </aside>
  );
}
