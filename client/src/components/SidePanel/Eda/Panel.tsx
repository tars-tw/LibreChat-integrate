import { useId, useMemo, useState } from 'react';
import { CircuitBoard } from 'lucide-react';
import { Dropdown, EmptyState } from '@librechat/client';
import type { TranslationKeys } from '~/hooks/useLocalize';
import { useSelectedTarsDomain } from '~/components/Chat/Menus/Tars/domain';
import { tarsEdaOwners, pickTarsEdaOwner } from './owners';
import { useTarsEdaAgentsQuery } from '~/data-provider';
import { PanelHeader } from '~/components/ui';
import Validation from './Validation';
import { useLocalize } from '~/hooks';
import Records from './Records';
import Answers from './Answers';
import Rules from './Rules';
import Order from './Order';
import Files from './Files';

type Section = 'records' | 'files' | 'rules' | 'order' | 'validation' | 'answers';

const SECTIONS: Array<{
  id: Section;
  title: TranslationKeys;
  /** The owner's switch that shows it; the last four all belong to the rules tool. */
  feature: 'records' | 'files' | 'rules';
  Component: React.ComponentType<{ ownerId: string }>;
}> = [
  { id: 'records', title: 'com_ui_tars_eda_records', feature: 'records', Component: Records },
  { id: 'files', title: 'com_ui_tars_eda_files', feature: 'files', Component: Files },
  { id: 'rules', title: 'com_ui_tars_eda_rules', feature: 'rules', Component: Rules },
  { id: 'order', title: 'com_ui_tars_eda_order', feature: 'rules', Component: Order },
  {
    id: 'validation',
    title: 'com_ui_tars_eda_validation',
    feature: 'rules',
    Component: Validation,
  },
  { id: 'answers', title: 'com_ui_tars_eda_answers', feature: 'rules', Component: Answers },
];

/**
 * pwc_tars's schematic-to-netlist screens. Their data belongs to a saved agent that carries
 * the tools, or to a brain that switches them on, so the panel offers the user's owners
 * itself, starting on the chat's agent, then the chat's brain, when that is one of them.
 */
export default function TarsEdaPanel() {
  const localize = useLocalize();
  const headingId = useId();
  const { domains, selectedId, selectedAgentId } = useSelectedTarsDomain();
  const { data: agents } = useTarsEdaAgentsQuery();
  const [pickedOwner, setPickedOwner] = useState<string | null>(null);
  const [picked, setPicked] = useState<Section | null>(null);

  const owners = useMemo(() => tarsEdaOwners(domains, agents), [domains, agents]);
  const owner = pickTarsEdaOwner(owners, [pickedOwner, selectedAgentId, selectedId]);
  const ownerId = owner?.id ?? '';
  const features = owner?.features;

  const sections = useMemo(
    () => SECTIONS.filter((section) => features?.[section.feature]),
    [features],
  );
  const active = sections.find((section) => section.id === picked) ?? sections[0];

  return (
    <div
      role="region"
      aria-labelledby={headingId}
      className="flex h-full w-full flex-col overflow-hidden pt-2"
    >
      <PanelHeader title={localize('com_ui_tars_eda_title')} titleId={headingId}>
        {owners.length > 1 && (
          <Dropdown
            value={ownerId}
            onChange={setPickedOwner}
            options={owners.map((candidate) => ({
              value: candidate.id,
              label: localize(
                candidate.kind === 'agent'
                  ? 'com_ui_tars_eda_owner_agent'
                  : 'com_ui_tars_eda_owner_brain',
                { name: candidate.name },
              ),
            }))}
            className="w-full"
            triggerClassName="w-full"
            sameWidth
            ariaLabel={localize('com_ui_tars_eda_brain')}
            testId="tars-eda-brain"
          />
        )}
        {sections.length > 1 && active && (
          <Dropdown
            value={active.id}
            onChange={(value) => setPicked(value as Section)}
            options={sections.map((section) => ({
              value: section.id,
              label: localize(section.title),
            }))}
            className="w-full"
            triggerClassName="w-full"
            sameWidth
            ariaLabel={localize('com_ui_tars_eda_section')}
            testId="tars-eda-section"
          />
        )}
      </PanelHeader>
      {active ? (
        <active.Component key={`${ownerId}-${active.id}`} ownerId={ownerId} />
      ) : (
        <EmptyState
          icon={CircuitBoard}
          title={localize('com_ui_tars_eda_unavailable_title')}
          description={localize('com_ui_tars_eda_unavailable')}
        />
      )}
    </div>
  );
}
