import { ugcCategories } from '../services/ugc-policy.js';
import { FastifyDynamicSwaggerOptions } from '@fastify/swagger';
import { FastifySwaggerUiOptions } from '@fastify/swagger-ui';

export const swaggerOptions: FastifyDynamicSwaggerOptions = {
  openapi: {
    info: {
      title: 'Marketplace API - Enterprise Architecture',
      description:
        'API corporativa estruturada com padrão Singleton, TypeScript com tipagem estrita via Interfaces, separação de camadas (Controllers, Services, Repositories) e Swagger.',
      version: '1.0.0',
    },
    servers: [
      {
        url: '/',
        description: 'Servidor atual',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Insira o token JWT no formato: Bearer {token}',
        },
      },
    },
    tags: [
      {
        name: 'Auth',
        description: 'Endpoints de autenticação (Registro de usuários e Login)',
      },
      {
        name: 'Products',
        description:
          'Endpoints de catálogo de produtos (Listagem, Consulta e Cadastro)',
      },
      {
        name: 'Profile',
        description: 'Endpoints exibição de perfil',
      },
    ],
  },
};

export const swaggerUiOptions: FastifySwaggerUiOptions = {
  routePrefix: '/docs',
  uiConfig: {
    docExpansion: 'list',
    deepLinking: true,
  },
  staticCSP: true,
  transformStaticCSP: (header) => header,
};

// Schemas OpenAPI para as Rotas
export const authSchemas = {
  register: {
    tags: ['Auth'],
    summary: 'Registrar um novo usuário',
    description:
      'Cria uma nova conta de usuário no sistema conforme a estrutura da tabela USUÁRIO e retorna o token JWT.',
    body: {
      type: 'object',
      required: ['username', 'email', 'password'],
      properties: {
        username: {
          type: 'string',
          minLength: 3,
          maxLength: 50,
          example: 'pedrosilva',
        },
        email: {
          type: 'string',
          format: 'email',
          maxLength: 255,
          example: 'pedro@exemplo.com',
        },
        password: {
          type: 'string',
          minLength: 8,
          maxLength: 72,
          example: 'senhaSegura123',
        },
        avatar_url: {
          type: 'string',
          maxLength: 255,
          nullable: true,
          example: 'https://cdn.exemplo.com/avatars/user.png',
        },
        roblox_user_id: {
          type: 'string',
          maxLength: 50,
          nullable: true,
          example: '123456789',
        },
        role: {
          type: 'string',
          enum: ['buyer', 'creator'],
          default: 'buyer',
          example: 'buyer',
        },
      },
    },
    response: {
      201: {
        description: 'Usuário registrado com sucesso',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: {
            type: 'string',
            example: 'Usuário registrado com sucesso',
          },
          data: {
            type: 'object',
            properties: {
              user: {
                type: 'object',
                properties: {
                  user_id: { type: 'integer', example: 1 },
                  username: { type: 'string', example: 'pedrosilva' },
                  email: { type: 'string', example: 'pedro@exemplo.com' },
                  avatar_url: { type: 'string', nullable: true, example: null },
                  roblox_user_id: {
                    type: 'string',
                    nullable: true,
                    example: null,
                  },
                  role: {
                    type: 'string',
                    enum: ['buyer', 'creator', 'admin'],
                    example: 'buyer',
                  },
                  masterrole: { type: 'boolean', example: false },
                  status: {
                    type: 'string',
                    enum: ['active', 'suspended', 'banned'],
                    example: 'active',
                  },
                  created_at: { type: 'string', format: 'date-time' },
                  updated_at: { type: 'string', format: 'date-time' },
                  creator: {
                    type: 'object',
                    nullable: true,
                    properties: {
                      user_id: { type: 'integer' },
                      username: { type: 'string' },
                      avatar_url: { type: 'string', nullable: true },
                    },
                  },
                },
              },
              token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsIn...' },
              expiresIn: { type: 'string', example: '1d' },
            },
          },
          timestamp: { type: 'string' },
        },
      },
      400: {
        description: 'Dados inválidos na requisição',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'AppError' },
          message: {
            type: 'string',
            example: 'O username deve ter entre 3 e 50 caracteres.',
          },
          statusCode: { type: 'number', example: 400 },
          timestamp: { type: 'string' },
        },
      },
      409: {
        description: 'Conflito de e-mail ou username já existente',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'AppError' },
          message: {
            type: 'string',
            example: 'Já existe um usuário cadastrado com este e-mail.',
          },
          statusCode: { type: 'number', example: 409 },
          timestamp: { type: 'string' },
        },
      },
    },
  },

  login: {
    tags: ['Auth'],
    summary: 'Autenticar usuário (Login)',
    description:
      'Valida as credenciais enviadas (e-mail ou username) e retorna o token JWT.',
    body: {
      type: 'object',
      required: ['password'],
      properties: {
        email: {
          type: 'string',
          format: 'email',
          example: 'pedro@exemplo.com',
        },
        username: { type: 'string', maxLength: 255, example: 'pedrosilva' },
        password: { type: 'string', example: 'senhaSegura123' },
      },
    },
    response: {
      200: {
        description: 'Login efetuado com sucesso',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'Login realizado com sucesso' },
          data: {
            type: 'object',
            properties: {
              user: {
                type: 'object',
                properties: {
                  user_id: { type: 'integer', example: 1 },
                  username: { type: 'string', example: 'pedrosilva' },
                  email: { type: 'string', example: 'pedro@exemplo.com' },
                  avatar_url: { type: 'string', nullable: true, example: null },
                  roblox_user_id: {
                    type: 'string',
                    nullable: true,
                    example: null,
                  },
                  role: {
                    type: 'string',
                    enum: ['buyer', 'creator', 'admin'],
                    example: 'buyer',
                  },
                  masterrole: { type: 'boolean', example: false },
                  status: {
                    type: 'string',
                    enum: ['active', 'suspended', 'banned'],
                    example: 'active',
                  },
                  created_at: { type: 'string', format: 'date-time' },
                  updated_at: { type: 'string', format: 'date-time' },
                  creator: {
                    type: 'object',
                    nullable: true,
                    properties: {
                      user_id: { type: 'integer' },
                      username: { type: 'string' },
                      avatar_url: { type: 'string', nullable: true },
                    },
                  },
                },
              },
              token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsIn...' },
              expiresIn: { type: 'string', example: '1d' },
            },
          },
          timestamp: { type: 'string' },
        },
      },
      401: {
        description: 'Credenciais inválidas',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'AppError' },
          message: { type: 'string', example: 'Credenciais inválidas.' },
          statusCode: { type: 'number', example: 401 },
          timestamp: { type: 'string' },
        },
      },
      403: {
        description: 'Conta inativa, suspensa ou banida',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'AppError' },
          message: {
            type: 'string',
            example: 'Esta conta de usuário está suspensa.',
          },
          statusCode: { type: 'number', example: 403 },
          timestamp: { type: 'string' },
        },
      },
    },
  },
};

const modelFilesSchema = {
  type: 'array',
  nullable: true,
  maxItems: 50,
  items: {
    type: 'object',
    required: ['url', 'filename'],
    properties: {
      url: { type: 'string' },
      filename: { type: 'string' },
      stored_filename: { type: 'string' },
      format: { type: 'string' },
      filesize: { type: 'integer' },
      is_primary: { type: 'boolean' },
    },
  },
};

export const productSchemas = {
  create: {
    tags: ['Products'],
    summary: 'Cadastrar novo produto UGC',
    description:
      'Cria e persiste um novo produto UGC no catálogo do marketplace associado ao criador autenticado.',
    body: {
      type: 'object',
      required: ['title', 'price', 'asset_type'],
      properties: {
        title: {
          type: 'string',
          minLength: 2,
          maxLength: 150,
          example: 'Chapéu Valkyrie Celestial',
        },
        description: {
          type: 'string',
          nullable: true,
          example: 'Item UGC exclusivo para avatares Roblox.',
        },
        price: { type: 'number', minimum: 0.01, example: 149.9 },
        currency: {
          type: 'string',
          minLength: 3,
          maxLength: 3,
          default: 'BRL',
          example: 'BRL',
        },
        roblox_asset_id: {
          type: 'string',
          maxLength: 50,
          nullable: true,
          example: '1839201948',
        },
        asset_type: {
          type: 'string',
          enum: [
            'hat',
            'shirt',
            'pants',
            'accessory',
            'gear',
            'other',
            ...Object.keys(ugcCategories),
          ],
          example: 'hat',
        },
        thumbnail_url: {
          type: 'string',
          nullable: true,
          example: 'https://cdn.exemplo.com/ugc/valkyrie.png',
        },
        image_front_url: { type: 'string', nullable: true },
        image_back_url: { type: 'string', nullable: true },
        image_left_url: { type: 'string', nullable: true },
        image_right_url: { type: 'string', nullable: true },
        preview_videos: {
          type: 'array',
          nullable: true,
          maxItems: 5,
          uniqueItems: true,
          items: {
            type: 'string',
            pattern: '^/uploads/images/img_[0-9a-f-]{36}[.](mp4|webm)$',
          },
        },
        preview_images: {
          type: 'array',
          items: { type: 'string' },
          nullable: true,
          example: ['https://cdn.exemplo.com/ugc/preview1.png'],
        },
        model_3d_url: { type: 'string', nullable: true },
        model_3d_filename: { type: 'string', nullable: true },
        model_3d_format: { type: 'string', nullable: true },
        model_3d_filesize: { type: 'integer', nullable: true },
        model_3d_files: modelFilesSchema,
        status: {
          type: 'string',
          enum: [
            'draft',
            'pending_review',
            'published',
            'rejected',
            'archived',
          ],
          default: 'draft',
          example: 'draft',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          nullable: true,
          example: ['roblox', 'ugc', 'valkyrie', 'hat'],
        },
        category_id: { type: 'integer', nullable: true, example: 1 },
        creator_id: { type: 'integer', nullable: true, example: 1 },
      },
    },
    response: {
      201: {
        description: 'Produto UGC criado com sucesso',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'Produto criado com sucesso' },
          data: {
            type: 'object',
            properties: {
              item_id: { type: 'integer', example: 1 },
              creator_id: { type: 'integer', nullable: true, example: 1 },
              category_id: { type: 'integer', nullable: true, example: 1 },
              title: { type: 'string', example: 'Chapéu Valkyrie Celestial' },
              description: {
                type: 'string',
                nullable: true,
                example: 'Item UGC exclusivo para avatares Roblox.',
              },
              price: { type: 'number', example: 149.9 },
              currency: { type: 'string', example: 'BRL' },
              roblox_asset_id: {
                type: 'string',
                nullable: true,
                example: '1839201948',
              },
              asset_type: { type: 'string', example: 'hat' },
              thumbnail_url: {
                type: 'string',
                nullable: true,
                example: 'https://cdn.exemplo.com/ugc/valkyrie.png',
              },
              image_front_url: { type: 'string', nullable: true },
              image_back_url: { type: 'string', nullable: true },
              image_left_url: { type: 'string', nullable: true },
              image_right_url: { type: 'string', nullable: true },
              preview_videos: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              preview_images: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              model_3d_url: { type: 'string', nullable: true },
              model_3d_filename: { type: 'string', nullable: true },
              model_3d_format: { type: 'string', nullable: true },
              model_3d_filesize: { type: 'integer', nullable: true },
              model_3d_files: modelFilesSchema,
              status: { type: 'string', example: 'draft' },
              tags: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              created_at: { type: 'string', format: 'date-time' },
              updated_at: { type: 'string', format: 'date-time' },
              creator: {
                type: 'object',
                nullable: true,
                properties: {
                  user_id: { type: 'integer' },
                  username: { type: 'string' },
                  avatar_url: { type: 'string', nullable: true },
                },
              },
              category: {
                type: 'object',
                nullable: true,
                properties: {
                  category_id: { type: 'integer' },
                  name: { type: 'string' },
                  slug: { type: 'string' },
                  asset_type: { type: 'string' },
                  description: { type: 'string', nullable: true },
                  icon_url: { type: 'string', nullable: true },
                  status: { type: 'string' },
                },
              },
            },
          },
          timestamp: { type: 'string' },
        },
      },
      400: {
        description: 'Dados inválidos para criação do produto',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'AppError' },
          message: {
            type: 'string',
            example: 'O título do produto deve ter no mínimo 2 caracteres.',
          },
          statusCode: { type: 'number', example: 400 },
          timestamp: { type: 'string' },
        },
      },
    },
  },

  list: {
    tags: ['Products'],
    summary: 'Listar produtos UGC com filtros e paginação',
    description:
      'Retorna a listagem de produtos UGC com opções de filtro por categoria, tipo de asset, status, busca textual e faixa de preço.',
    querystring: {
      type: 'object',
      properties: {
        category_id: {
          type: 'integer',
          description: 'Filtrar por ID da categoria',
        },
        creator_id: {
          type: 'integer',
          description: 'Filtrar por ID do criador',
        },
        asset_type: {
          type: 'string',
          enum: [
            'hat',
            'shirt',
            'pants',
            'accessory',
            'gear',
            'other',
            ...Object.keys(ugcCategories),
          ],
          description: 'Filtrar por tipo de asset UGC',
        },
        status: {
          type: 'string',
          enum: [
            'draft',
            'pending_review',
            'published',
            'rejected',
            'archived',
            'sold',
            'reserved',
            'all',
          ],
          description: 'Filtrar por status do produto',
        },
        search: {
          type: 'string',
          description: 'Buscar por termo no título ou descrição',
        },
        minPrice: { type: 'number', description: 'Preço mínimo' },
        maxPrice: { type: 'number', description: 'Preço máximo' },
        limit: {
          type: 'integer',
          default: 10,
          description: 'Quantidade máxima de itens por página',
        },
        offset: {
          type: 'integer',
          default: 0,
          description: 'Deslocamento/offset de paginação',
        },
      },
    },
    response: {
      200: {
        description: 'Lista de produtos retornada com sucesso',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {
            type: 'object',
            properties: {
              products: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    item_id: { type: 'integer', example: 1 },
                    creator_id: { type: 'integer', nullable: true, example: 1 },
                    category_id: {
                      type: 'integer',
                      nullable: true,
                      example: 1,
                    },
                    title: {
                      type: 'string',
                      example: 'Chapéu Valkyrie Celestial',
                    },
                    description: { type: 'string', nullable: true },
                    price: { type: 'number', example: 149.9 },
                    currency: { type: 'string', example: 'BRL' },
                    roblox_asset_id: { type: 'string', nullable: true },
                    asset_type: { type: 'string', example: 'hat' },
                    thumbnail_url: { type: 'string', nullable: true },
                    image_front_url: { type: 'string', nullable: true },
                    image_back_url: { type: 'string', nullable: true },
                    image_left_url: { type: 'string', nullable: true },
                    image_right_url: { type: 'string', nullable: true },
                    preview_videos: {
                      type: 'array',
                      items: { type: 'string' },
                      nullable: true,
                    },
                    preview_images: {
                      type: 'array',
                      items: { type: 'string' },
                      nullable: true,
                    },
                    model_3d_url: { type: 'string', nullable: true },
                    model_3d_filename: { type: 'string', nullable: true },
                    model_3d_format: { type: 'string', nullable: true },
                    model_3d_filesize: { type: 'integer', nullable: true },
                    model_3d_files: modelFilesSchema,
                    status: { type: 'string', example: 'published' },
                    tags: {
                      type: 'array',
                      items: { type: 'string' },
                      nullable: true,
                    },
                    created_at: { type: 'string', format: 'date-time' },
                    updated_at: { type: 'string', format: 'date-time' },
                    creator: {
                      type: 'object',
                      nullable: true,
                      properties: {
                        user_id: { type: 'integer' },
                        username: { type: 'string' },
                        avatar_url: { type: 'string', nullable: true },
                      },
                    },
                    category: {
                      type: 'object',
                      nullable: true,
                      properties: {
                        category_id: { type: 'integer' },
                        name: { type: 'string' },
                        slug: { type: 'string' },
                        asset_type: { type: 'string' },
                        description: { type: 'string', nullable: true },
                        icon_url: { type: 'string', nullable: true },
                        status: { type: 'string' },
                      },
                    },
                  },
                },
              },
              total: { type: 'integer', example: 1 },
              limit: { type: 'integer', example: 10 },
              offset: { type: 'integer', example: 0 },
            },
          },
          timestamp: { type: 'string' },
        },
      },
    },
  },

  getById: {
    tags: ['Products'],
    summary: 'Obter produto UGC por ID',
    description:
      'Recupera os detalhes de um produto UGC específico através do ID (item_id).',
    params: {
      type: 'object',
      required: ['id'],
      properties: {
        id: {
          type: 'integer',
          description: 'Identificador único do produto (item_id numérico)',
        },
      },
    },
    response: {
      200: {
        description: 'Produto encontrado com sucesso',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {
            type: 'object',
            properties: {
              item_id: { type: 'integer', example: 1 },
              creator_id: { type: 'integer', nullable: true, example: 1 },
              category_id: { type: 'integer', nullable: true, example: 1 },
              title: { type: 'string', example: 'Chapéu Valkyrie Celestial' },
              description: { type: 'string', nullable: true },
              price: { type: 'number', example: 149.9 },
              currency: { type: 'string', example: 'BRL' },
              roblox_asset_id: { type: 'string', nullable: true },
              asset_type: { type: 'string', example: 'hat' },
              thumbnail_url: { type: 'string', nullable: true },
              image_front_url: { type: 'string', nullable: true },
              image_back_url: { type: 'string', nullable: true },
              image_left_url: { type: 'string', nullable: true },
              image_right_url: { type: 'string', nullable: true },
              preview_videos: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              preview_images: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              model_3d_url: { type: 'string', nullable: true },
              model_3d_filename: { type: 'string', nullable: true },
              model_3d_format: { type: 'string', nullable: true },
              model_3d_filesize: { type: 'integer', nullable: true },
              model_3d_files: modelFilesSchema,
              status: { type: 'string', example: 'published' },
              tags: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              created_at: { type: 'string', format: 'date-time' },
              updated_at: { type: 'string', format: 'date-time' },
              creator: {
                type: 'object',
                nullable: true,
                properties: {
                  user_id: { type: 'integer' },
                  username: { type: 'string' },
                  avatar_url: { type: 'string', nullable: true },
                },
              },
              category: {
                type: 'object',
                nullable: true,
                properties: {
                  category_id: { type: 'integer' },
                  name: { type: 'string' },
                  slug: { type: 'string' },
                  asset_type: { type: 'string' },
                  description: { type: 'string', nullable: true },
                  icon_url: { type: 'string', nullable: true },
                  status: { type: 'string' },
                },
              },
            },
          },
          timestamp: { type: 'string' },
        },
      },
      404: {
        description: 'Produto não encontrado',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'AppError' },
          message: {
            type: 'string',
            example: "Produto com id '...' não encontrado.",
          },
          statusCode: { type: 'number', example: 404 },
          timestamp: { type: 'string' },
        },
      },
    },
  },

  update: {
    tags: ['Products'],
    summary: 'Atualizar dados de um produto UGC',
    description: 'Atualiza os dados de um produto existente no catálogo.',
    params: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'integer', description: 'ID do produto' },
      },
    },
    body: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 2, maxLength: 150 },
        description: { type: 'string', nullable: true },
        price: { type: 'number', minimum: 0.01 },
        currency: { type: 'string', minLength: 3, maxLength: 3 },
        roblox_asset_id: { type: 'string', maxLength: 50, nullable: true },
        asset_type: {
          type: 'string',
          enum: [
            'hat',
            'shirt',
            'pants',
            'accessory',
            'gear',
            'other',
            ...Object.keys(ugcCategories),
          ],
        },
        thumbnail_url: { type: 'string', nullable: true },
        image_front_url: { type: 'string', nullable: true },
        image_back_url: { type: 'string', nullable: true },
        image_left_url: { type: 'string', nullable: true },
        image_right_url: { type: 'string', nullable: true },
        preview_videos: {
          type: 'array',
          nullable: true,
          maxItems: 5,
          uniqueItems: true,
          items: {
            type: 'string',
            pattern: '^/uploads/images/img_[0-9a-f-]{36}[.](mp4|webm)$',
          },
        },
        preview_images: {
          type: 'array',
          items: { type: 'string' },
          nullable: true,
        },
        model_3d_url: { type: 'string', nullable: true },
        model_3d_filename: { type: 'string', nullable: true },
        model_3d_format: { type: 'string', nullable: true },
        model_3d_filesize: { type: 'integer', nullable: true },
        model_3d_files: modelFilesSchema,
        status: {
          type: 'string',
          enum: [
            'draft',
            'pending_review',
            'published',
            'rejected',
            'archived',
            'sold',
          ],
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          nullable: true,
        },
        category_id: { type: 'integer', nullable: true },
        creator_id: { type: 'integer', nullable: true },
      },
    },
    response: {
      200: {
        description: 'Produto atualizado com sucesso',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'Produto editado com sucesso' },
          data: {
            type: 'object',
            properties: {
              item_id: { type: 'integer', example: 1 },
              creator_id: { type: 'integer', nullable: true, example: 1 },
              category_id: { type: 'integer', nullable: true, example: 1 },
              title: { type: 'string', example: 'Chapéu Valkyrie Celestial' },
              description: { type: 'string', nullable: true },
              price: { type: 'number', example: 149.9 },
              currency: { type: 'string', example: 'BRL' },
              roblox_asset_id: { type: 'string', nullable: true },
              asset_type: { type: 'string', example: 'hat' },
              thumbnail_url: { type: 'string', nullable: true },
              image_front_url: { type: 'string', nullable: true },
              image_back_url: { type: 'string', nullable: true },
              image_left_url: { type: 'string', nullable: true },
              image_right_url: { type: 'string', nullable: true },
              preview_videos: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              preview_images: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              model_3d_url: { type: 'string', nullable: true },
              model_3d_filename: { type: 'string', nullable: true },
              model_3d_format: { type: 'string', nullable: true },
              model_3d_filesize: { type: 'integer', nullable: true },
              model_3d_files: modelFilesSchema,
              status: { type: 'string', example: 'published' },
              tags: {
                type: 'array',
                items: { type: 'string' },
                nullable: true,
              },
              created_at: { type: 'string', format: 'date-time' },
              updated_at: { type: 'string', format: 'date-time' },
              creator: {
                type: 'object',
                nullable: true,
                properties: {
                  user_id: { type: 'integer' },
                  username: { type: 'string' },
                  avatar_url: { type: 'string', nullable: true },
                },
              },
              category: {
                type: 'object',
                nullable: true,
                properties: {
                  category_id: { type: 'integer' },
                  name: { type: 'string' },
                  slug: { type: 'string' },
                  asset_type: { type: 'string' },
                  description: { type: 'string', nullable: true },
                  icon_url: { type: 'string', nullable: true },
                  status: { type: 'string' },
                },
              },
            },
          },
          timestamp: { type: 'string' },
        },
      },
      400: {
        description: 'Dados inválidos na requisição',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'AppError' },
          message: { type: 'string', example: 'Dados inválidos.' },
          statusCode: { type: 'number', example: 400 },
          timestamp: { type: 'string' },
        },
      },
      404: {
        description: 'Produto não encontrado',
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'AppError' },
          message: {
            type: 'string',
            example: "Produto com id '...' não encontrado.",
          },
          statusCode: { type: 'number', example: 404 },
          timestamp: { type: 'string' },
        },
      },
    },
  },
};

// export const profile = {
//   profile: {
//     tags: ['Profile'],
//     summary: 'Registrar um novo usuário',
//     description: 'Cria uma nova conta de usuário no sistema conforme a estrutura da tabela USUÁRIO e retorna o token JWT.',
//     querystring: {
//       type: 'object',
//       properties: {

//       }
//     }
//   }
// }
