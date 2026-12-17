import { Fragment } from 'react';
import { BookOpen, SlidersHorizontal } from 'lucide-react';
import type { TTarsTraceRow } from 'librechat-data-provider';
import type { TraceSummary } from '../summary';
import {
  IdText,
  Row,
  Code,
  Mono,
  None,
  Note,
  Names,
  Group,
  Section,
  SubLabel,
  useSeparators,
} from '../Parts';
import { availableToolRows, USAGE_SOURCE_LABEL_KEYS } from '../turn';
import { hasRetrievalSettings } from '../summary';
import { modelSettings } from '../settings';
import { fmtJsonInline } from '../layout';
import { useLocalize } from '~/hooks';
import ModelPath from '../ModelPath';

type Provenance = NonNullable<TTarsTraceRow['payload']>;

/** The retrieval and generation settings the turn ran with. */
export default function TraceModel({ summary }: { summary: TraceSummary }) {
  const localize = useLocalize();
  const provenance = summary.provenanceRow?.payload;

  if (!summary.mirrored) {
    return (
      <Section icon={SlidersHorizontal} title={localize('com_ui_tars_audit_trace_model_params')}>
        {provenance == null ? (
          <None>{localize('com_ui_tars_audit_trace_no_record')}</None>
        ) : (
          <>
            <RetrievalSettings provenance={provenance} />
            <GenerationSettings summary={summary} provenance={provenance} />
          </>
        )}
      </Section>
    );
  }

  return (
    <>
      {provenance != null && hasRetrievalSettings(provenance) && (
        <Section icon={BookOpen} title={localize('com_ui_tars_audit_trace_retrieval_settings')}>
          <RetrievalSettings provenance={provenance} />
        </Section>
      )}
      <Section icon={SlidersHorizontal} title={localize('com_ui_tars_audit_trace_model_params')}>
        {provenance == null ? (
          <None>{localize('com_ui_tars_audit_trace_no_record')}</None>
        ) : (
          <>
            <GenerationSettings summary={summary} provenance={provenance} />
            <AvailableTools summary={summary} provenance={provenance} />
          </>
        )}
        <UsageBreakdown summary={summary} />
      </Section>
    </>
  );
}

/** What the model could have called, so "chose not to" and "never had it" read apart. */
function AvailableTools({
  summary,
  provenance,
}: {
  summary: TraceSummary;
  provenance: Provenance;
}) {
  const localize = useLocalize();
  const groups = availableToolRows(localize, provenance.available_tools ?? [], summary.names);
  if (groups.length === 0) {
    return null;
  }
  return (
    <Group label={localize('com_ui_tars_audit_trace_available_tools')}>
      {groups.map(({ server, label, tools }) => (
        <Row key={server ?? ''} label={<IdText>{label}</IdText>}>
          <Names names={tools} />
        </Row>
      ))}
    </Group>
  );
}

/** Who spent the tokens, shown once anything besides the chat model did. */
function UsageBreakdown({ summary }: { summary: TraceSummary }) {
  const localize = useLocalize();
  const { DOT } = useSeparators();
  if (!summary.usageShares.some(({ source }) => source !== 'model')) {
    return null;
  }
  return (
    <Group label={localize('com_ui_tars_audit_trace_token_usage')}>
      {summary.usageShares.map(({ source, input, output }) => (
        <Row key={source} label={localize(USAGE_SOURCE_LABEL_KEYS[source])}>
          {localize('com_ui_tars_audit_trace_input')} {input.toLocaleString()}
          {DOT}
          {localize('com_ui_tars_audit_trace_output')} {output.toLocaleString()}
        </Row>
      ))}
    </Group>
  );
}

function RetrievalSettings({ provenance }: { provenance: Provenance }) {
  const localize = useLocalize();
  return (
    <>
      <Group label={localize('com_ui_tars_audit_trace_embedding')}>
        {/* Grouped by knowledge base: two sharing one model would otherwise look identical. */}
        {provenance.embedding_profiles?.length ? (
          provenance.embedding_profiles.map((profile, index) => (
            <Fragment key={index}>
              <SubLabel>
                {profile.kb_name ||
                  (profile.kb_id ? (
                    <Mono>{profile.kb_id}</Mono>
                  ) : (
                    localize('com_ui_tars_audit_trace_kb_name_unknown')
                  ))}
              </SubLabel>
              <Row label={localize('com_ui_tars_audit_trace_model_label')} nested>
                <Mono>{profile.embedding_model_name}</Mono>
              </Row>
              {profile.embedding_dims != null && (
                <Row label={localize('com_ui_tars_audit_trace_vector_dims')} nested>
                  {profile.embedding_dims}
                </Row>
              )}
            </Fragment>
          ))
        ) : (
          <None>{localize('com_ui_tars_audit_trace_rag_not_enabled')}</None>
        )}
        {provenance.milvus_url && (
          <Row label={localize('com_ui_tars_audit_trace_vector_db')}>
            <Mono>
              {provenance.milvus_url}
              {provenance.milvus_port ? `:${provenance.milvus_port}` : ''}
            </Mono>
          </Row>
        )}
      </Group>
      {/* rerank_backend is a backend id (local_crossencoder / cohere); rerank_model_name is the model. */}
      {provenance.rerank_backend && (
        <Group label={localize('com_ui_tars_audit_trace_rerank')}>
          <Row label={localize('com_ui_tars_audit_trace_engine')}>{provenance.rerank_backend}</Row>
          {provenance.rerank_model_name && (
            <Row label={localize('com_ui_tars_audit_trace_model_label')}>
              <Mono>{provenance.rerank_model_name}</Mono>
            </Row>
          )}
          {provenance.retrieval_params?.rerank_floor_ratio != null && (
            <Row label={localize('com_ui_tars_audit_trace_score_floor_ratio')}>
              {provenance.retrieval_params.rerank_floor_ratio}{' '}
              {localize('com_ui_tars_audit_trace_score_floor_ratio_hint')}
            </Row>
          )}
        </Group>
      )}
      {provenance.retrieval_params && (
        <Group label={localize('com_ui_tars_audit_trace_retrieval_params')}>
          {provenance.retrieval_params.score_threshold != null && (
            <Row label={localize('com_ui_tars_audit_trace_similarity_threshold')}>
              {provenance.retrieval_params.score_threshold}
            </Row>
          )}
          {provenance.retrieval_params.default_limit != null && (
            <Row label={localize('com_ui_tars_audit_trace_kb_limit')}>
              {localize('com_ui_tars_audit_trace_records_unit', {
                count: provenance.retrieval_params.default_limit,
              })}
            </Row>
          )}
        </Group>
      )}
    </>
  );
}

/** The raw settings a call carried, as its client names them. */
function CallParams({ params }: { params: Provenance['model_kwargs'] }) {
  const localize = useLocalize();
  return Object.keys(params ?? {}).length > 0 ? (
    <Row label={localize('com_ui_tars_audit_trace_model_call_params')}>
      <Code>{fmtJsonInline(params)}</Code>
    </Row>
  ) : null;
}

/** A LibreChat turn's settings, named as the chat's own settings name them. */
function MirroredSettings({ provenance }: { provenance: Provenance }) {
  const { rows, rest } = modelSettings(useLocalize(), provenance);
  return (
    <>
      {rows.map(({ label, value, sent }) => (
        <Row key={label} label={label}>
          {sent ? value : <Note>{value}</Note>}
        </Row>
      ))}
      <CallParams params={rest} />
    </>
  );
}

function GenerationSettings({
  summary,
  provenance,
}: {
  summary: TraceSummary;
  provenance: Provenance;
}) {
  const localize = useLocalize();
  const { SEP } = useSeparators();
  return (
    <Group label={localize('com_ui_tars_audit_trace_generation')}>
      <Row label={localize('com_ui_tars_audit_trace_model_label')}>
        <ModelPath provider={summary.provider} model={provenance.model_name} />
      </Row>
      {summary.mirrored ? (
        <MirroredSettings provenance={provenance} />
      ) : (
        <>
          <Row label={localize('com_ui_tars_audit_trace_sampling_params')}>
            {provenance.temperature != null ? (
              <Code>{fmtJsonInline({ temperature: provenance.temperature })}</Code>
            ) : (
              '—'
            )}
          </Row>
          {/* What resolve_llm_kwargs actually passed; keys follow each model's config. */}
          <CallParams params={provenance.model_kwargs} />
        </>
      )}
      {/* Otherwise "chose not to search" and "never had the tool" look identical. */}
      {!summary.mirrored && (provenance.available_tools?.length ?? 0) > 0 && (
        <Row label={localize('com_ui_tars_audit_trace_available_tools')}>
          <Mono>{provenance.available_tools?.join(SEP)}</Mono>
        </Row>
      )}
      {provenance.native_tool_calling != null && (
        <Row label={localize('com_ui_tars_audit_trace_native_tool_calling')}>
          {provenance.native_tool_calling
            ? localize('com_ui_tars_audit_trace_native_tool_calling_native')
            : localize('com_ui_tars_audit_trace_native_tool_calling_json')}
        </Row>
      )}
      {provenance.model_endpoint && (
        <Row label={localize('com_ui_tars_audit_trace_model_endpoint')}>
          <Mono>{provenance.model_endpoint}</Mono>
        </Row>
      )}
    </Group>
  );
}
