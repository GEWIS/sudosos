import type { AxiosError } from 'axios';
import type { ToastServiceMethods } from 'openvue/toastservice';

interface ErrorResponse {
  message: string;
}

export function isErrorResponse(data: unknown): data is ErrorResponse {
  return (data as ErrorResponse) && (data as ErrorResponse).message !== undefined;
}

function isErrorMessage(data: unknown): data is string {
  return typeof data === 'string' && data.length > 0;
}

function decodeErrorData(data: unknown): unknown {
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
    const text = new TextDecoder().decode(data);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  return data;
}

// Method to add a toast involving an AxiosError
export function handleError(response: AxiosError, toast: ToastServiceMethods) {
  if (response.response) {
    const { status } = response.response;
    const data = decodeErrorData(response.response.data);
    const code = response.code;
    let message = 'An error has occurred';
    if (isErrorResponse(data)) {
      message = data.message;
    } else if (isErrorMessage(data)) {
      message = data;
    }
    toast.add({
      severity: 'error',
      summary: `${status} - ${code}`,
      detail: message,
      life: 3000,
    });
  }
}
