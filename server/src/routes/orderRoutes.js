/**
 * /api/orders — placing and tracking orders.
 * `/reference/:reference` is declared before `/:orderId` so the word "reference" is not read as an id.
 */
import { Router } from 'express';
import { authenticate, optionalAuthenticate } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import asyncHandler from '../utils/asyncHandler.js';
import {
  createOrderSchema,
  guestLookupQuerySchema,
  orderFeedbackSchema,
  orderIdParamSchema,
  orderReferenceParamSchema,
  orderStatusSchema,
  listOrdersQuerySchema,
  replaceOrderItemsSchema,
} from '../validation/orderSchemas.js';
import {
  browseOrders,
  cancelGuestOrder,
  changeOrderItems,
  changeOrderState,
  placeOrder,
  readOrder,
  readOrderByReference,
  reviewGuestOrder,
  reviewOrder,
} from '../controllers/orderController.js';
import { guestCancelSchema, guestFeedbackSchema } from '../validation/orderSchemas.js';

const router = Router();

router.post('/', optionalAuthenticate, validate(createOrderSchema), asyncHandler(placeOrder));

router.get(
  '/reference/:reference',
  optionalAuthenticate,
  validate(orderReferenceParamSchema, 'params'),
  validate(guestLookupQuerySchema, 'query'),
  asyncHandler(readOrderByReference),
);

/*
 * Guest actions on their own order, keyed by the printed reference. Declared before the /:orderId
 * routes so "reference" is never read as an id, and deliberately narrower than the admin routes:
 * a guest can cancel a pending order and review it, nothing else.
 */
router.patch(
  '/reference/:reference/status',
  optionalAuthenticate,
  validate(orderReferenceParamSchema, 'params'),
  validate(guestCancelSchema),
  asyncHandler(cancelGuestOrder),
);

router.post(
  '/reference/:reference/feedback',
  optionalAuthenticate,
  validate(orderReferenceParamSchema, 'params'),
  validate(guestFeedbackSchema),
  asyncHandler(reviewGuestOrder),
);

router.get('/', authenticate, validate(listOrdersQuerySchema, 'query'), asyncHandler(browseOrders));

router.get('/:orderId', authenticate, validate(orderIdParamSchema, 'params'), asyncHandler(readOrder));

router.patch(
  '/:orderId/items',
  authenticate,
  validate(orderIdParamSchema, 'params'),
  validate(replaceOrderItemsSchema),
  asyncHandler(changeOrderItems),
);

router.patch(
  '/:orderId/status',
  authenticate,
  validate(orderIdParamSchema, 'params'),
  validate(orderStatusSchema),
  asyncHandler(changeOrderState),
);

router.post(
  '/:orderId/feedback',
  authenticate,
  validate(orderIdParamSchema, 'params'),
  validate(orderFeedbackSchema),
  asyncHandler(reviewOrder),
);

export default router;
