import { z } from 'zod';

export const checkoutItemsSchema = z
  .array(
    z.object({
      product_id: z.number().int().positive().max(2147483647),
      quantity: z.literal(1),
    }),
  )
  .min(1)
  .max(20)
  .refine(
    (items) =>
      new Set(items.map((item) => item.product_id)).size === items.length,
  );

export interface IOrderItem {
  order_item_id: number;
  order_id: number;
  product_id: number;
  seller_id?: number | null;
  quantity: number;
  price_at_purchase: number;
  robux_at_purchase: number;
  platform_fee?: number;
  seller_amount?: number;
  /** Parte do desconto do cupom neste item (sai do valor do vendedor). */
  discount_amount?: number;
  downloaded_at?: Date | null;
  created_at: Date;
  order?: {
    order_id: number;
    transaction_code: string;
    status: string;
    buyer?: {
      user_id: number;
      username: string;
      avatar_url?: string | null;
    } | null;
  };
  product?: {
    item_id: number;
    title: string;
    thumbnail_url?: string | null;
    image_front_url?: string | null;
    model_3d_url?: string | null;
    model_3d_filename?: string | null;
    model_3d_format?: string | null;
    model_3d_filesize?: number | null;
    roblox_asset_id?: string | null;
    asset_type: string;
    price: number;
  } | null;
  seller?: {
    user_id: number;
    username: string;
    avatar_url?: string | null;
  } | null;
}

export interface IOrder {
  coupon_id?: number | null;
  discount_amount?: number;
  order_id: number;
  buyer_id: number;
  total_price: number;
  currency: string;
  total_robux: number;
  status: string;
  transaction_code: string;
  stripe_session_id?: string | null;
  asaas_checkout_id?: string | null;
  stripe_payment_intent_id?: string | null;
  platform_fee?: number;
  refund_reason?: string | null;
  refunded_at?: Date | null;
  downloaded_at?: Date | null;
  created_at: Date;
  updated_at: Date;
  items?: IOrderItem[];
  buyer?: {
    user_id: number;
    username: string;
    email: string;
    avatar_url?: string | null;
  } | null;
}

export interface ICreateOrderItemDTO {
  product_id: number;
  quantity: number;
}

export interface ICreateOrderDTO {
  buyer_id?: number;
  items: ICreateOrderItemDTO[];
  stripe_session_id?: string;
  stripe_payment_intent_id?: string;
}

export interface ICreateStripeCheckoutDTO {
  items: ICreateOrderItemDTO[];
  success_url?: string;
  cancel_url?: string;
}

export interface IRefundOrderDTO {
  order_id: number;
  reason?: string;
}
