export type ProductStatus = "active" | "archived";
export type ProductType = string;

export type ProductImage = {
  url: string;
  alt?: string;
  isMain: boolean;
  order: number;
};

export type ProductVariant = {
  id: string;
  model?: string;
  size?: string;
  color?: string;
  sku?: string;
  stock: number;
};

export type ProductDoc = {
  productType: ProductType;
  audience?: "hombre" | "mujer" | "ninos" | "todos";
  status: ProductStatus;
  slug: string;
  name: string;
  description: string;
  brand: string;
  category: string;
  price: number;
  salePrice?: number;
  onSale: boolean;
  images: ProductImage[];
  variants: ProductVariant[];
  /** Materialized inventory fields used by the admin operational views. */
  inventoryTotal?: number;
  inventoryState?: "OUT" | "LOW" | "HEALTHY";
  inventoryUpdatedAt?: unknown;
  searchTokens: string[];
  createdAt: unknown;
  updatedAt: unknown;
};

export type OrderStatus =
  | "PENDING_VALIDATION"
  | "SCHEDULED"
  | "PAYMENT_SENT"
  | "PAID"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "CANCELLED_EXPIRED";

export type OrderItemSnapshot = {
  productId: string;
  nameSnapshot: string;
  imageSnapshot: string;
  variantSnapshot: { id: string; model?: string; size?: string; color?: string };
  unitPriceSnapshot: number;
  qty: number;
};

export type OrderDoc = {
  publicCode: string;
  trackingToken: string;
  status: OrderStatus;
  reservedUntil: unknown;
  customer: { name: string; email: string; phone: string };
  shipping:
    | {
        method: "LIMA_DELIVERY";
        receiverName: string;
        receiverDni: string;
        receiverPhone: string;
        district: string;
        addressLine1: string;
        reference?: string;
      }
    | {
        method: "AGENCIA_PROVINCIA";
        receiverName: string;
        receiverDni: string;
        receiverPhone: string;
        department: string;
        province: string;
        agencyName: string;
        agencyAddress: string;
        reference?: string;
      };
  itemsSnapshots: OrderItemSnapshot[];
  totals: { subtotal: number; discountAmount?: number; shippingCost?: number; totalToPay: number };
  couponCode?: string;
  payment: {
    method?: "YAPE" | "PLIN" | "OTHER";
    receiptImageUrl?: string;
    operationCode?: string;
    paymentSentAt?: unknown;
  };
  createdAt: unknown;
  updatedAt: unknown;
};

export type StoreSettingsDoc = {
  storeName: string;
  theme?: "dark" | "light";
  homePromoEnabled?: boolean;
  homePromo?: {
    title?: string;
    message?: string;
    rightNote?: string;
    couponCode?: string;
    discountPercent?: number;
    freeShippingFrom?: number;
  };
  publicContactEmail: string;
  publicWhatsapp: string;
  businessInformation?: {
    storeHours?: string;
    deliveryLima?: string;
    deliveryProvinces?: string;
    exchangePeriod?: string;
    exchangeConditions?: string;
  };
  socialLinks?: { instagram?: string; tiktok?: string; facebook?: string; whatsapp?: string };
  paymentInstructions: { yapeName?: string; yapeNumber?: string; plinName?: string; plinNumber?: string };
  productTypes?: Array<{
    key: string;
    label: string;
    subtitle?: string;
    cta?: string;
    enabled?: boolean;
    imageUrl?: string;
  }>;
  updatedAt: unknown;
};
