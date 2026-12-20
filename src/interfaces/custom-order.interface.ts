export interface ICustomOrder {
  custom_order_id: number;
  buyer_id: number;
  seller_id: number;
  product_id?: number | null;
  title: string;
  category: string;
  description: string;
  budget?: number | null;
  currency: string;
  deadline_days?: number | null;
  reference_images?: string[] | null;
  contact_method?: string | null;
  contact_info?: string | null;
  status:
    | 'pending'
    | 'accepted'
    | 'in_progress'
    | 'completed'
    | 'rejected'
    | 'cancelled';
  seller_notes?: string | null;
  created_at: Date;
  updated_at: Date;
  buyer?: {
    user_id: number;
    username: string;
    avatar_url?: string | null;
    email: string;
  };
  seller?: {
    user_id: number;
    username: string;
    avatar_url?: string | null;
    email: string;
  };
}

export interface ICreateCustomOrderDTO {
  seller_id: number;
  product_id?: number;
  title: string;
  category?: string;
  description: string;
  budget?: number;
  currency?: string;
  deadline_days?: number;
  reference_images?: string[];
  contact_method?: string;
  contact_info?: string;
}

export interface IUpdateCustomOrderStatusDTO {
  status:
    | 'pending'
    | 'accepted'
    | 'in_progress'
    | 'completed'
    | 'rejected'
    | 'cancelled';
  seller_notes?: string;
}
