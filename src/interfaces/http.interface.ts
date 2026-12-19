export interface IApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
  timestamp: string;
}

export interface IErrorResponse {
  success: false;
  error: string;
  message: string;
  statusCode: number;
  timestamp: string;
  details?: unknown;
}

// export interface IPaginationMeta {
//   total: number;
//   limit: number;
//   offset: number;
//   page?: number;
//   totalPages?: number;
// }
