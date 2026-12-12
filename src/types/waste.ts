// Định nghĩa cấu trúc dữ liệu kết quả phân loại rác
export type WasteCategoryId =
  | 'plastic'
  | 'paper'
  | 'glass'
  | 'metal'
  | 'organic'
  | 'hazardous'
  | 'other';

export interface PredictionItem {
  className: string;
  probability: number;
}

export interface WasteGuide {
  categoryId: WasteCategoryId;
  labelVi: string;
  binName: string;
  binColor: string;
  accentHex: string;
  thumb: string;
  instructions: string[];
  tip: string;
}

export interface ScanRecord {
  id: string;
  timestamp: number;
  className: string;
  categoryId: WasteCategoryId;
  probability: number;
  source: 'camera' | 'image';
}
