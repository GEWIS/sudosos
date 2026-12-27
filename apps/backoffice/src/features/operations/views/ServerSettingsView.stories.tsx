import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  ServerSettingsContent,
  type ServerSettingsContentProps,
  type SettingsCardModel,
} from '../components/ServerSettingsContent';
import type { OpeningCategoriesCardProps } from '../components/OpeningCategoriesCard';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });

const loadingModel: SettingsCardModel = {
  state: 'loading',
  value: null,
  fetching: false,
  loadError: null,
};

const offModel: SettingsCardModel = {
  state: 'loaded',
  value: false,
  fetching: false,
  loadError: null,
};

const onModel: SettingsCardModel = {
  state: 'loaded',
  value: true,
  fetching: false,
  loadError: null,
};

const onOpeningChange = fn();
const onRetryOpening = fn();
const onRetryOpeningSave = fn();

const openingModel: OpeningCategoriesCardProps = {
  state: 'loaded',
  value: { beforeAlcoholTimeId: 3, fromAlcoholTimeId: 4 },
  options: [
    { id: 4, name: 'Alcoholic' },
    { id: 3, name: 'Non-alcoholic' },
    { id: 5, name: 'Snacks' },
  ],
  loadError: null,
  canManage: true,
  saving: false,
  saveError: null,
  onChange: onOpeningChange,
  onRetryLoad: onRetryOpening,
  onRetrySave: onRetryOpeningSave,
};

const openingLoading: OpeningCategoriesCardProps = {
  ...openingModel,
  state: 'loading',
  value: null,
  options: [],
};

const onMaintenanceChange = fn();
const onWrappedChange = fn();
const onRetryMaintenance = fn();
const onRetryWrapped = fn();
const onRetryMaintenanceSave = fn();
const onRetryWrappedSave = fn();
const onRetryServiceMessage = fn();
const onSaveServiceMessage = fn(async (_message: string) => true);
const rendererLoadTimeoutMs = 10_000;

const serviceMessage: ServerSettingsContentProps['serviceMessage'] = {
  state: 'loaded',
  stored: '',
  loadError: null,
  canChange: true,
  saving: false,
  saveError: null,
  onRetryLoad: onRetryServiceMessage,
  onSave: onSaveServiceMessage,
};

const loadingServiceMessage: ServerSettingsContentProps['serviceMessage'] = {
  ...serviceMessage,
  state: 'loading',
  stored: null,
};

function StabilitySwapHarness(props: ServerSettingsContentProps) {
  const [loaded, setLoaded] = useState(false);

  return (
    <div>
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded((value) => !value)}
        type="button"
      >
        Toggle loaded state
      </button>
      <ServerSettingsContent
        {...props}
        serviceMessage={loaded ? serviceMessage : loadingServiceMessage}
        maintenance={loaded ? offModel : loadingModel}
        openingCategories={loaded ? openingModel : openingLoading}
        wrapped={loaded ? offModel : loadingModel}
      />
    </div>
  );
}

const defaultArgs: ServerSettingsContentProps = {
  maintenance: offModel,
  wrapped: offModel,
  serviceMessage,
  openingCategories: openingModel,
  canManageMaintenance: true,
  overrideMaintenance: true,
  canManageWrapped: true,
  savingMaintenance: false,
  savingWrapped: false,
  maintenanceSaveError: null,
  wrappedSaveError: null,
  announcement: '',
  onMaintenanceChange,
  onWrappedChange,
  onRetryMaintenance,
  onRetryWrapped,
  onRetryMaintenanceSave,
  onRetryWrappedSave,
};

const meta: Meta<typeof ServerSettingsContent> = {
  title: 'Backoffice/Operations/Server Settings',
  component: ServerSettingsContent,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="mx-auto max-w-[90rem] p-6">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: defaultArgs,
  beforeEach: async () => {
    onMaintenanceChange.mockClear();
    onOpeningChange.mockClear();
    onRetryOpening.mockClear();
    onRetryOpeningSave.mockClear();
    onWrappedChange.mockClear();
    onRetryMaintenance.mockClear();
    onRetryWrapped.mockClear();
    onRetryMaintenanceSave.mockClear();
    onRetryWrappedSave.mockClear();
    onRetryServiceMessage.mockClear();
    onSaveServiceMessage.mockClear();
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof ServerSettingsContent>;

export const Loading: Story = {
  args: {
    maintenance: loadingModel,
    wrapped: loadingModel,
    serviceMessage: loadingServiceMessage,
    openingCategories: openingLoading,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Server settings', level: 1 })).toBeVisible();
    await expect(canvas.getByTestId('maintenance-settings-card')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByTestId('wrapped-settings-card')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByTestId('service-message-card')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('textbox', { name: 'Message' })).toBeDisabled();
    await expect(canvas.queryByText('No message, so the wallet shows no warning.')).toBeNull();
    await expect(canvas.getByText('Maintenance mode active')).toBeVisible();
    await expect(canvas.getByText('Wrapped visible')).toBeVisible();
    await expect(canvas.queryAllByRole('switch')).toHaveLength(0);
  },
};

export const Failed: Story = {
  args: {
    maintenance: {
      state: 'error',
      value: null,
      fetching: false,
      loadError: 'Request failed with status 503',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByTestId('maintenance-settings-card');
    await expect(within(card).getByRole('alert')).toHaveTextContent('Could not load maintenance mode.');
    await expect(within(card).getByRole('alert')).toHaveTextContent('Request failed with status 503');
    await expect(within(card).queryByRole('switch')).toBeNull();
    await userEvent.click(within(card).getByRole('button', { name: 'Retry' }));
    await expect(onRetryMaintenance).toHaveBeenCalledTimes(1);
    await expect(canvas.getByTestId('wrapped-settings-card')).not.toHaveAttribute('aria-busy');
  },
};

export const FailedWithoutDetail: Story = {
  args: {
    maintenance: { state: 'error', value: null, fetching: false, loadError: null },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByTestId('maintenance-settings-card');
    await expect(within(card).getByRole('alert')).toHaveTextContent('Could not load maintenance mode.');
    await expect(within(card).getByRole('button', { name: 'Retry' })).toBeVisible();
  },
};

export const SaveFailed: Story = {
  args: {
    maintenanceSaveError: 'Request failed with status 500',
    wrappedSaveError: 'Request failed with status 500',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const maintenanceCard = canvas.getByTestId('maintenance-settings-card');
    const wrappedCard = canvas.getByTestId('wrapped-settings-card');
    await expect(within(maintenanceCard).getByRole('alert')).toHaveTextContent('Could not save maintenance mode.');
    await expect(within(wrappedCard).getByRole('alert')).toHaveTextContent('Could not save Wrapped setting.');
    await userEvent.click(within(maintenanceCard).getByRole('button', { name: 'Retry' }));
    await expect(onRetryMaintenanceSave).toHaveBeenCalledTimes(1);
    await userEvent.click(within(wrappedCard).getByRole('button', { name: 'Retry' }));
    await expect(onRetryWrappedSave).toHaveBeenCalledTimes(1);
  },
};

export const Stale: Story = {
  args: {
    maintenance: { ...offModel, fetching: true },
    wrapped: { ...offModel, fetching: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText('Checking...')).toHaveLength(2);
    await expect(canvas.getAllByText('Off')).toHaveLength(2);
    await expect(canvas.getByRole('switch', { name: 'Maintenance mode active' })).toBeVisible();
  },
};

export const LoadedOff: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText('Off')).toHaveLength(2);
    const maintenance = canvas.getByRole('switch', { name: 'Maintenance mode active' });
    const wrapped = canvas.getByRole('switch', { name: 'Wrapped visible' });
    await expect(maintenance).not.toBeChecked();
    await expect(wrapped).not.toBeChecked();
    await userEvent.click(maintenance);
    await expect(onMaintenanceChange).toHaveBeenCalledWith(true);
    await userEvent.click(wrapped);
    await expect(onWrappedChange).toHaveBeenCalledWith(true);
  },
};

export const LoadedOn: Story = {
  args: { maintenance: onModel, wrapped: onModel },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText('On')).toHaveLength(2);
    const maintenance = canvas.getByRole('switch', { name: 'Maintenance mode active' });
    const wrapped = canvas.getByRole('switch', { name: 'Wrapped visible' });
    await expect(maintenance).toBeChecked();
    await expect(wrapped).toBeChecked();
    await userEvent.click(maintenance);
    await expect(onMaintenanceChange).toHaveBeenCalledWith(false);
  },
};

export const PendingSave: Story = {
  args: { savingMaintenance: true, savingWrapped: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('switch', { name: 'Maintenance mode active' })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('switch', { name: 'Wrapped visible' })).toHaveAttribute('aria-busy', 'true');
  },
};

export const PartialPermissions: Story = {
  args: { canManageMaintenance: false, canManageWrapped: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const maintenance = canvas.getByRole('switch', { name: 'Maintenance mode active' });
    await expect(maintenance).toBeDisabled();
    await expect(canvas.getByText('You do not have permission to change maintenance mode.')).toBeVisible();
    await expect(canvas.getByRole('switch', { name: 'Wrapped visible' })).toBeEnabled();
    await expect(canvas.getAllByText('Off')).toHaveLength(2);
  },
};

export const OverrideMissing: Story = {
  args: { canManageMaintenance: true, overrideMaintenance: false, canManageWrapped: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('switch', { name: 'Maintenance mode active' })).toBeDisabled();
    await expect(canvas.getByText('Enabling maintenance requires maintenance override.')).toBeVisible();
    await expect(canvas.getByRole('switch', { name: 'Wrapped visible' })).toBeEnabled();
  },
};

export const MaintenanceActive: Story = {
  args: {
    maintenance: onModel,
    wrapped: offModel,
    announcement: 'Maintenance mode enabled.',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Maintenance mode enabled.')).toHaveAttribute('role', 'status');
    await expect(canvas.getByRole('switch', { name: 'Maintenance mode active' })).toBeChecked();
    await expect(canvas.getByText('On')).toBeVisible();
  },
};

export const ServiceMessagePreview: Story = {
  play: async ({ canvasElement }) => {
    const card = within(within(canvasElement).getByTestId('service-message-card'));
    const save = card.getByRole('button', { name: 'Save message' });
    await expect(save).toBeDisabled();
    await expect(card.getByText('No message, so the wallet shows no warning.')).toBeVisible();

    await userEvent.type(card.getByRole('textbox', { name: 'Message' }), '  Top-ups are **down**');
    const preview = await card.findByRole('note', {}, { timeout: rendererLoadTimeoutMs });
    await expect(preview).toHaveTextContent('Top-ups are down');
    await expect(within(preview).getByText('down').tagName).toBe('STRONG');
    await expect(card.getByText('20 of 500 characters')).toBeVisible();

    await userEvent.click(save);
    await expect(onSaveServiceMessage).toHaveBeenCalledWith('Top-ups are **down**');
    await expect(await card.findByText('Service message saved.')).toBeVisible();
  },
};

export const ServiceMessageTooLong: Story = {
  args: { serviceMessage: { ...serviceMessage, stored: 'a'.repeat(500) } },
  play: async ({ canvasElement }) => {
    const card = within(within(canvasElement).getByTestId('service-message-card'));
    const textarea = card.getByRole('textbox', { name: 'Message' });
    await userEvent.type(textarea, 'b');
    await expect(await card.findByText('Use at most 500 characters.')).toBeVisible();
    await expect(textarea).toHaveAttribute('aria-invalid', 'true');
    await userEvent.click(card.getByRole('button', { name: 'Save message' }));
    await expect(onSaveServiceMessage).not.toHaveBeenCalled();
  },
};

export const ServiceMessageFailed: Story = {
  args: {
    serviceMessage: {
      ...serviceMessage,
      state: 'error',
      stored: null,
      loadError: 'Request failed with status 500',
    },
  },
  play: async ({ canvasElement }) => {
    const card = within(within(canvasElement).getByTestId('service-message-card'));
    await expect(card.getByRole('alert')).toHaveTextContent('Could not load the service message.');
    await expect(card.queryByRole('textbox')).toBeNull();
    await userEvent.click(card.getByRole('button', { name: 'Retry' }));
    await expect(onRetryServiceMessage).toHaveBeenCalledTimes(1);
  },
};

export const ServiceMessageReadOnly: Story = {
  args: { serviceMessage: { ...serviceMessage, stored: 'Top-ups are down', canChange: false } },
  play: async ({ canvasElement }) => {
    const card = within(within(canvasElement).getByTestId('service-message-card'));
    await expect(card.getByRole('textbox', { name: 'Message' })).toBeDisabled();
    await expect(card.getByText('You do not have permission to change the service message.')).toBeVisible();
    await expect(await card.findByRole('note', {}, { timeout: rendererLoadTimeoutMs })).toHaveTextContent(
      'Top-ups are down',
    );
    await expect(card.getByRole('button', { name: 'Save message' })).toBeDisabled();
  },
};

export const ServiceMessageSaveFailed: Story = {
  args: {
    serviceMessage: { ...serviceMessage, stored: 'Old', saveError: 'Request failed with status 500' },
  },
  play: async ({ canvasElement }) => {
    const card = within(within(canvasElement).getByTestId('service-message-card'));
    await expect(card.getByRole('alert')).toHaveTextContent('Could not save the service message.');
    await expect(card.getByRole('textbox', { name: 'Message' })).toHaveValue('Old');
  },
};

export const OpeningCategoryPicked: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const before = canvas.getByRole('combobox', { name: 'Before alcohol time' });
    await expect(before).toHaveTextContent('Non-alcoholic');
    await userEvent.click(before);
    await userEvent.click(within(document.body).getByRole('option', { name: 'Snacks' }));
    await expect(onOpeningChange).toHaveBeenCalledWith({
      beforeAlcoholTimeId: 5,
      fromAlcoholTimeId: 4,
    });
  },
};

export const OpeningCategoryDeleted: Story = {
  args: {
    openingCategories: { ...openingModel, value: { beforeAlcoholTimeId: 99, fromAlcoholTimeId: null } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('combobox', { name: 'Before alcohol time' })).toHaveTextContent(
      'Deleted category',
    );
    await expect(canvas.getByRole('combobox', { name: 'From alcohol time' })).toHaveTextContent('All');
  },
};

export const OpeningCategoriesFailed: Story = {
  args: {
    openingCategories: {
      ...openingModel,
      state: 'error',
      value: null,
      loadError: 'Request failed with status 500',
    },
  },
  play: async ({ canvasElement }) => {
    const card = within(within(canvasElement).getByTestId('opening-categories-card'));
    await expect(card.getByRole('alert')).toHaveTextContent('Could not load the opening categories.');
    await userEvent.click(card.getByRole('button', { name: 'Retry' }));
    await expect(onRetryOpening).toHaveBeenCalledTimes(1);
  },
};

export const OpeningCategoriesReadOnly: Story = {
  args: { openingCategories: { ...openingModel, canManage: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('combobox', { name: 'From alcohol time' })).toBeDisabled();
    await expect(
      canvas.getByText('You do not have permission to change the opening categories.'),
    ).toBeVisible();
  },
};

export const NarrowViewport: Story = {
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const maintenance = canvas.getByTestId('maintenance-settings-card');
    const wrapped = canvas.getByTestId('wrapped-settings-card');
    await expect(maintenance).toBeVisible();
    await expect(wrapped).toBeVisible();
    const maintenanceRect = maintenance.getBoundingClientRect();
    const wrappedRect = wrapped.getBoundingClientRect();
    await expect(maintenanceRect.width).toBeLessThanOrEqual(window.innerWidth);
    await expect(wrappedRect.width).toBeLessThanOrEqual(window.innerWidth);
    await expect(maintenanceRect.top).toBeLessThan(wrappedRect.top);
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <StabilitySwapHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const maintenanceBefore = canvas.getByTestId('maintenance-settings-card').getBoundingClientRect();
    const wrappedBefore = canvas.getByTestId('wrapped-settings-card').getBoundingClientRect();
    const messageBefore = canvas.getByTestId('service-message-card').getBoundingClientRect();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(canvas.getAllByText('Off')).toHaveLength(2);

    const maintenanceAfter = canvas.getByTestId('maintenance-settings-card').getBoundingClientRect();
    const wrappedAfter = canvas.getByTestId('wrapped-settings-card').getBoundingClientRect();
    const messageAfter = canvas.getByTestId('service-message-card').getBoundingClientRect();
    await expect(messageAfter.top).toBeCloseTo(messageBefore.top, 0);
    await expect(messageAfter.height).toBeCloseTo(messageBefore.height, 0);

    await expect(maintenanceAfter.left).toBeCloseTo(maintenanceBefore.left, 0);
    await expect(maintenanceAfter.top).toBeCloseTo(maintenanceBefore.top, 0);
    await expect(maintenanceAfter.width).toBeCloseTo(maintenanceBefore.width, 0);
    await expect(maintenanceAfter.height).toBeCloseTo(maintenanceBefore.height, 0);
    await expect(wrappedAfter.left).toBeCloseTo(wrappedBefore.left, 0);
    await expect(wrappedAfter.top).toBeCloseTo(wrappedBefore.top, 0);
    await expect(wrappedAfter.width).toBeCloseTo(wrappedBefore.width, 0);
    await expect(wrappedAfter.height).toBeCloseTo(wrappedBefore.height, 0);
  },
};
