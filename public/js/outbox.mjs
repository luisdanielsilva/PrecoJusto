// Saving a purchase: queue on the phone first, then send. Sending again later is safe (client_id).
import { api, ApiError } from './api.mjs';
import * as queue from './queue.mjs';

// → {status: 'sent', purchase} | {status: 'queued'} | {status: 'rejected', message}
export async function savePurchase(item) {
  await queue.add(item);
  try {
    const { purchase, points = 0, request_points = 0, request = null } = await api('purchase', { method: 'POST', body: item });
    await queue.remove(item.client_id);
    return { status: 'sent', purchase, points, request_points, request };
  } catch (err) {
    if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
      await queue.remove(item.client_id); // the form is still open: the person corrects it there
      return { status: 'rejected', message: err.message };
    }
    return { status: 'queued' }; // offline, timeout or server error: stays on the phone
  }
}
