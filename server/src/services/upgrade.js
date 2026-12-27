import { Order } from '../models/work.js';
import { statusOf } from './match.js';

/* Orders saved by an older version may say "ready" when the numbers do not agree. Runs at every start and changes nothing the second time. */
export async function upgrade() {
  for (const o of await Order.find({ status: { $in: ['held', 'ready'] } }).lean()) {
    const status = statusOf(o);
    if (status !== o.status) await Order.updateOne({ _id: o._id, status: o.status }, { status }, { timestamps: false });
  }
}
