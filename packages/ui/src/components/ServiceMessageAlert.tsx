import { lazy } from 'react';
import { Alert, type AlertProps } from './Alert';
import type { MarkdownProps } from './Markdown';

function PlainMessage({ source }: MarkdownProps) {
  return <p className="whitespace-pre-line wrap-anywhere">{source}</p>;
}

const MessageContent = lazy(() =>
  import('./MarkdownContent').catch(() => ({ default: PlainMessage })),
);

export interface ServiceMessageAlertProps extends Pick<AlertProps, 'className' | 'role'> {
  message: string;
}

export function ServiceMessageAlert({ message, ...props }: ServiceMessageAlertProps) {
  return (
    <Alert variant="warning" {...props}>
      <MessageContent compact source={message} />
    </Alert>
  );
}
