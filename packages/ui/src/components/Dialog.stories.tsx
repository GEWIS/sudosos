import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { useState } from 'react';
import { Button } from './Button';
import { Combobox } from './Combobox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './Dialog';

const meta: Meta = {
  title: 'Primitives/Dialog',
};

export default meta;
type Story = StoryObj;

export const Interactive: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Confirm payout</Button>
      </DialogTrigger>
      <DialogContent closeLabel="Close">
        <DialogHeader>
          <DialogTitle>Confirm balance payout</DialogTitle>
          <DialogDescription>This creates a payout transfer out of your SudoSOS balance.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button>Approve</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Confirm payout' }));
    const dialog = await within(document.body).findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  },
};

const closeWhileBusy = fn();

export const Busy: Story = {
  name: 'stays open while its request runs',
  render: () => (
    <Dialog busy onOpenChange={closeWhileBusy} open>
      <DialogContent aria-describedby={undefined} className="animate-none!" closeLabel="Close">
        <DialogTitle>Rename role</DialogTitle>
        <Button aria-busy="true">Saving...</Button>
      </DialogContent>
    </Dialog>
  ),
  play: async ({ canvasElement }) => {
    closeWhileBusy.mockClear();
    const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(closeWhileBusy).not.toHaveBeenCalled();
    expect(dialog).toBeVisible();
  },
};

const receiptLines = Array.from({ length: 30 }, (_, index) => `Product line ${index + 1}`);

function SheetExample() {
  return (
    <Dialog defaultOpen>
      <DialogContent layout="sheet" aria-describedby={undefined} className="animate-none!" closeLabel="Close">
        <div className="grid gap-4">
          <DialogTitle className="pr-10 text-xl">Purchase at BAC Borrel</DialogTitle>
          <ul className="grid gap-2">
            {receiptLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <DialogClose asChild>
            <Button variant="outline">Done</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function sheetParts(canvasElement: HTMLElement) {
  const body = within(canvasElement.ownerDocument.body);
  const dialog = body.getByRole('dialog', { name: 'Purchase at BAC Borrel' });
  const close = within(dialog).getByRole('button', { name: 'Close' });
  const scroller = dialog.querySelector<HTMLElement>('[data-dialog-body]')!;
  return { dialog, close, scroller };
}

async function expectLongContentScrollsUnderAPinnedClose(canvasElement: HTMLElement) {
  const { dialog, close, scroller } = sheetParts(canvasElement);
  await waitFor(() => expect(close).toHaveFocus());
  expect(close.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(close.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
  expect(dialog.scrollHeight).toBe(dialog.clientHeight);
  const before = close.getBoundingClientRect().top;
  scroller.scrollTop = scroller.scrollHeight;
  await waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(0));
  expect(close.getBoundingClientRect().top).toBe(before);
  expect(within(dialog).getByRole('button', { name: 'Done' })).toBeVisible();
}

function CenteredExample({ lines }: { lines: number }) {
  const [person, setPerson] = useState('');
  return (
    <Dialog defaultOpen>
      <DialogContent aria-describedby={undefined} className="animate-none!" closeLabel="Close">
        <DialogHeader>
          <DialogTitle>Purchase at BAC Borrel</DialogTitle>
        </DialogHeader>
        <Combobox
          emptyText="No people found"
          errorText="People could not be loaded"
          inputValue={person}
          label="Person"
          loadingText="Searching"
          onInputChange={setPerson}
          onRetry={fn()}
          onValueChange={fn()}
          options={receiptLines.slice(0, 8).map((line) => ({ value: line, label: line }))}
          retryLabel="Try again"
          status="ready"
          value={null}
        />
        <ul className="grid gap-2">
          {receiptLines.slice(0, lines).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <DialogClose asChild>
          <Button variant="outline">Done</Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

export const CenteredLongContent: Story = {
  name: 'centred dialog keeps long content inside the window and scrolls it',
  globals: { viewport: { value: 'desktop' } },
  render: () => <CenteredExample lines={30} />,
  play: async ({ canvasElement }) => {
    const view = canvasElement.ownerDocument.defaultView!;
    const { dialog, close, scroller } = sheetParts(canvasElement);
    const box = dialog.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(16);
    expect(box.bottom).toBeLessThanOrEqual(view.innerHeight - 16);
    expect(close.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(close.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    const before = close.getBoundingClientRect().top;
    scroller.scrollTop = scroller.scrollHeight;
    await waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(0));
    expect(close.getBoundingClientRect().top).toBe(before);
  },
};

export const CenteredCombobox: Story = {
  name: 'centred dialog lets a combobox list extend past its edge',
  globals: { viewport: { value: 'desktop' } },
  render: () => <CenteredExample lines={1} />,
  play: async ({ canvasElement }) => {
    const { dialog } = sheetParts(canvasElement);
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Person' }));
    const list = await within(dialog).findByRole('listbox');
    await waitFor(() =>
      expect(list.getBoundingClientRect().bottom).toBeGreaterThan(
        dialog.getBoundingClientRect().bottom + 40,
      ),
    );
    const { left, bottom } = list.getBoundingClientRect();
    expect(list.contains(canvasElement.ownerDocument.elementFromPoint(left + 20, bottom - 20))).toBe(
      true,
    );
  },
};

function FooterExample({ sticky }: { sticky?: boolean }) {
  return (
    <Dialog defaultOpen>
      <DialogContent aria-describedby={undefined} className="animate-none!" closeLabel="Close">
        <DialogHeader>
          <DialogTitle>Edit container</DialogTitle>
        </DialogHeader>
        <ul className="grid gap-2">
          {receiptLines.slice(0, sticky ? 30 : 2).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <DialogFooter sticky={sticky}>
          <Button className="sm:mr-auto" variant="ghost">
            Delete container
          </Button>
          <Button variant="outline">Cancel</Button>
          <Button>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function footerParts(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog');
  const box = (name: string) =>
    within(dialog).getByRole('button', { name }).getBoundingClientRect();
  return {
    dialog: dialog.getBoundingClientRect(),
    other: box('Delete container'),
    cancel: box('Cancel'),
    save: box('Save'),
  };
}

export const FooterOnDesktop: Story = {
  name: 'footer puts the action right and the way out beside it',
  globals: { viewport: { value: 'desktop' } },
  render: () => <FooterExample />,
  play: async ({ canvasElement }) => {
    const { dialog, other, cancel, save } = footerParts(canvasElement);
    expect(save.right).toBeCloseTo(dialog.right - 25, 0);
    expect(cancel.right).toBeCloseTo(save.left - 8, 0);
    expect(other.left).toBeCloseTo(dialog.left + 25, 0);
    for (const button of [other, cancel, save]) expect(button.height).toBe(40);
  },
};

export const FooterOnPhone: Story = {
  name: 'footer stacks full-width 44px buttons on a phone, action first',
  globals: { viewport: { value: 'phone' } },
  render: () => <FooterExample />,
  play: async ({ canvasElement }) => {
    const { other, cancel, save } = footerParts(canvasElement);
    expect(save.bottom).toBeLessThan(cancel.top);
    expect(cancel.bottom).toBeLessThan(other.top);
    for (const button of [other, cancel, save]) {
      expect(button.height).toBeGreaterThanOrEqual(44);
      expect(button.width).toBe(save.width);
    }
  },
};

export const StickyFooter: Story = {
  name: 'sticky footer stays in view while a long form scrolls',
  globals: { viewport: { value: 'desktop' } },
  render: () => <FooterExample sticky />,
  play: async ({ canvasElement }) => {
    const before = footerParts(canvasElement);
    expect(before.save.bottom).toBeCloseTo(before.dialog.bottom - 25, 0);
    const scroller =
      canvasElement.ownerDocument.querySelector<HTMLElement>('[data-dialog-body]')!;
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    scroller.scrollTop = scroller.scrollHeight;
    await waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(0));
    expect(footerParts(canvasElement).save.top).toBeCloseTo(before.save.top, 0);
  },
};

export const SheetOnPhone: Story = {
  name: 'sheet rests on the bottom edge of a phone and scrolls inside',
  globals: { viewport: { value: 'phone' } },
  render: () => <SheetExample />,
  play: async ({ canvasElement }) => {
    const view = canvasElement.ownerDocument.defaultView!;
    expect(view.innerWidth).toBe(390);
    const { dialog } = sheetParts(canvasElement);
    const box = dialog.getBoundingClientRect();
    expect(box.left).toBe(0);
    expect(box.width).toBe(view.innerWidth);
    expect(box.bottom).toBeCloseTo(view.innerHeight, 0);
    expect(box.top).toBeGreaterThanOrEqual(40);
    await expectLongContentScrollsUnderAPinnedClose(canvasElement);
  },
};

export const SheetOnDesktop: Story = {
  name: 'sheet is a centred dialog on desktop and scrolls inside',
  globals: { viewport: { value: 'desktop' } },
  render: () => <SheetExample />,
  play: async ({ canvasElement }) => {
    const view = canvasElement.ownerDocument.defaultView!;
    expect(view.innerWidth).toBe(1280);
    const { dialog } = sheetParts(canvasElement);
    const box = dialog.getBoundingClientRect();
    expect(box.width).toBe(512);
    expect((box.left + box.right) / 2).toBeCloseTo(view.innerWidth / 2, 0);
    expect((box.top + box.bottom) / 2).toBeCloseTo(view.innerHeight / 2, 0);
    expect(box.top).toBeGreaterThanOrEqual(32);
    await expectLongContentScrollsUnderAPinnedClose(canvasElement);
  },
};

const drawerLinks = Array.from({ length: 30 }, (_, index) => `Section ${index + 1}`);

function DrawerExample({
  defaultOpen = false,
  instant = false,
}: {
  defaultOpen?: boolean;
  instant?: boolean;
}) {
  return (
    <Dialog defaultOpen={defaultOpen}>
      <DialogTrigger asChild>
        <Button>Open navigation</Button>
      </DialogTrigger>
      <DialogContent
        closeLabel="Close"
        layout="drawer"
        aria-describedby={undefined}
        className={instant ? 'animate-none!' : undefined}
      >
        <div className="grid gap-4">
          <DialogTitle className="pr-10">Navigation</DialogTitle>
          <ul className="grid gap-2">
            {drawerLinks.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <DialogClose asChild>
            <Button variant="outline">Done</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const Drawer: Story = {
  render: () => <DrawerExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const view = canvasElement.ownerDocument.defaultView!;
    const trigger = canvas.getByRole('button', { name: 'Open navigation' });

    await userEvent.click(trigger);

    const dialog = await body.findByRole('dialog', { name: 'Navigation' });
    await waitFor(() => expect(dialog).toBeVisible());
    await waitFor(() => expect(dialog.getBoundingClientRect().left).toBe(0));

    const box = dialog.getBoundingClientRect();
    expect(box.top).toBe(0);
    expect(box.bottom).toBeCloseTo(view.innerHeight, 0);
    expect(box.width).toBeLessThanOrEqual(288);
    expect(box.width).toBeLessThanOrEqual(view.innerWidth - 48);

    const close = within(dialog).getByRole('button', { name: 'Close' });
    await waitFor(() => expect(close).toHaveFocus());
    expect(close.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(close.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(within(dialog).getByText('Section 1')).toBeVisible();

    const scroller = dialog.querySelector<HTMLElement>('[data-dialog-body]')!;
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(dialog.scrollHeight).toBe(dialog.clientHeight);
    const before = close.getBoundingClientRect().top;
    scroller.scrollTop = scroller.scrollHeight;
    await waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(0));
    expect(close.getBoundingClientRect().top).toBe(before);
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeVisible();

    await userEvent.click(close);
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const DrawerOnPhone: Story = {
  name: 'drawer rests on the left edge of a phone and stays open for a11y',
  globals: { viewport: { value: 'phone' } },
  render: () => <DrawerExample defaultOpen instant />,
  play: async ({ canvasElement }) => {
    const view = canvasElement.ownerDocument.defaultView!;
    expect(view.innerWidth).toBe(390);
    const body = within(canvasElement.ownerDocument.body);
    const dialog = body.getByRole('dialog', { name: 'Navigation' });
    const close = within(dialog).getByRole('button', { name: 'Close' });
    const box = dialog.getBoundingClientRect();
    expect(box.left).toBe(0);
    expect(box.top).toBe(0);
    expect(box.width).toBe(288);
    expect(box.bottom).toBeCloseTo(view.innerHeight, 0);
    await waitFor(() => expect(close).toHaveFocus());
  },
};
