#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import axios, { AxiosInstance, AxiosError } from "axios";
import FormData from "form-data";

interface ServerConfig {
  apiKey: string;
  baseUrl: string;
  timeout?: number;
}

// Tool definitions
const TOOLS = [
  {
    name: "list_models",
    description: "Lists available AI models for video, audio, and image generation on Hedra",
    inputSchema: {
      type: "object",
      properties: {
        types: {
          type: "array",
          items: { type: "string" },
          description: "Filter models by type (e.g., video, audio, image)"
        }
      },
      required: []
    }
  },
  {
    name: "list_assets",
    description: "Lists user assets including images, audio, video, and voice files",
    inputSchema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["text", "image", "audio", "video", "voice"],
          description: "Type of assets to list"
        },
        ids: {
          type: "array",
          items: { type: "string" },
          description: "Filter by specific asset IDs"
        }
      },
      required: ["type"]
    }
  },
  {
    name: "create_asset",
    description: "Creates a new asset placeholder for uploading files",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the asset"
        },
        type: {
          type: "string",
          enum: ["text", "image", "audio", "video", "voice"],
          description: "Type of the asset"
        }
      },
      required: ["name", "type"]
    }
  },
  {
    name: "upload_asset",
    description: "Uploads a file to an existing asset. Provide file content as base64 encoded string.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Asset ID to upload to"
        },
        file_base64: {
          type: "string",
          description: "Base64 encoded file content"
        },
        filename: {
          type: "string",
          description: "Original filename with extension"
        }
      },
      required: ["id", "file_base64", "filename"]
    }
  },
  {
    name: "list_generations",
    description: "Lists generation jobs with pagination and filtering options",
    inputSchema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["text", "image", "audio", "video", "voice"],
          description: "Filter by generation type"
        },
        created_before: {
          type: "string",
          description: "Filter generations created before this date (ISO format)"
        },
        created_after: {
          type: "string",
          description: "Filter generations created after this date (ISO format)"
        },
        prompt_query: {
          type: "string",
          description: "Search by prompt text"
        },
        limit: {
          type: "number",
          description: "Number of results per page (default: 100)"
        },
        offset: {
          type: "number",
          description: "Offset for pagination (default: 0)"
        }
      },
      required: []
    }
  },
  {
    name: "generate_video",
    description: "Generates a video from text prompt, image, and optional audio using AI models like Character-3, Veo, Sora, Kling, MiniMax",
    inputSchema: {
      type: "object",
      properties: {
        ai_model_id: {
          type: "string",
          description: "ID of the AI model to use (get from list_models)"
        },
        text_prompt: {
          type: "string",
          description: "Text prompt describing the video content"
        },
        start_keyframe_id: {
          type: "string",
          description: "ID of an uploaded image asset to use as start keyframe"
        },
        start_keyframe_url: {
          type: "string",
          description: "URL of image to use as start keyframe (alternative to start_keyframe_id)"
        },
        end_keyframe_id: {
          type: "string",
          description: "ID of an uploaded image asset to use as end keyframe"
        },
        audio_id: {
          type: "string",
          description: "ID of an uploaded audio asset to use"
        },
        resolution: {
          type: "string",
          description: "Video resolution (e.g., 540p, 720p)"
        },
        aspect_ratio: {
          type: "string",
          description: "Video aspect ratio (16:9, 9:16, 1:1)"
        },
        duration_ms: {
          type: "number",
          description: "Video duration in milliseconds"
        },
        batch_size: {
          type: "number",
          description: "Number of video variations to generate (1-8)",
          minimum: 1,
          maximum: 8
        },
        seed: {
          type: "number",
          description: "Seed for reproducible generation"
        }
      },
      required: ["ai_model_id", "text_prompt"]
    }
  },
  {
    name: "generate_video_with_tts",
    description: "Generates a video with text-to-speech audio in one call",
    inputSchema: {
      type: "object",
      properties: {
        ai_model_id: {
          type: "string",
          description: "ID of the video AI model to use"
        },
        text_prompt: {
          type: "string",
          description: "Text prompt describing the video content"
        },
        start_keyframe_id: {
          type: "string",
          description: "ID of an uploaded image asset to use as keyframe"
        },
        voice_id: {
          type: "string",
          description: "ID of the voice to use for TTS"
        },
        speech_text: {
          type: "string",
          description: "Text to convert to speech for the video"
        },
        resolution: {
          type: "string",
          description: "Video resolution (e.g., 540p, 720p)"
        },
        aspect_ratio: {
          type: "string",
          description: "Video aspect ratio (16:9, 9:16, 1:1)"
        },
        stability: {
          type: "number",
          description: "Voice stability (0-1)",
          minimum: 0,
          maximum: 1
        },
        speed: {
          type: "number",
          description: "Speech speed multiplier"
        }
      },
      required: ["ai_model_id", "text_prompt", "voice_id", "speech_text"]
    }
  },
  {
    name: "generate_text_to_speech",
    description: "Generates audio from text using text-to-speech",
    inputSchema: {
      type: "object",
      properties: {
        voice_id: {
          type: "string",
          description: "ID of the voice to use"
        },
        text: {
          type: "string",
          description: "Text to convert to speech"
        },
        model_id: {
          type: "string",
          description: "ID of the TTS model to use"
        },
        stability: {
          type: "number",
          description: "Voice stability (0-1)",
          minimum: 0,
          maximum: 1
        },
        speed: {
          type: "number",
          description: "Speech speed multiplier"
        },
        language: {
          type: "string",
          description: "Language code or 'auto'"
        }
      },
      required: ["voice_id", "text"]
    }
  },
  {
    name: "generate_image",
    description: "Generates an image from a text prompt",
    inputSchema: {
      type: "object",
      properties: {
        text_prompt: {
          type: "string",
          description: "Text prompt describing the image"
        },
        ai_model_id: {
          type: "string",
          description: "ID of the image model to use"
        },
        aspect_ratio: {
          type: "string",
          enum: ["1:1", "16:9", "9:16"],
          description: "Image aspect ratio"
        },
        seed: {
          type: "number",
          description: "Seed for reproducible generation"
        }
      },
      required: ["text_prompt"]
    }
  },
  {
    name: "get_generation_status",
    description: "Gets the status of a generation job including progress and download URLs",
    inputSchema: {
      type: "object",
      properties: {
        generation_id: {
          type: "string",
          description: "ID of the generation to check"
        }
      },
      required: ["generation_id"]
    }
  },
  {
    name: "get_credits",
    description: "Gets the current credit balance and usage information",
    inputSchema: {
      type: "object",
      properties: {},
      required: []
    }
  }
];

class HedraMCPServer {
  private server: Server;
  private axiosInstance: AxiosInstance;
  private config: ServerConfig;

  constructor(config: ServerConfig) {
    this.config = config;
    this.axiosInstance = axios.create({
      baseURL: config.baseUrl,
      timeout: config.timeout || 60000,
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": config.apiKey
      }
    });

    this.server = new Server(
      { name: "mcp-server-hedra", version: "1.0.0" },
      { capabilities: { tools: {} } }
    );

    this.setupHandlers();
    this.setupErrorHandling();
  }

  private setupErrorHandling(): void {
    this.server.onerror = (error) => {
      console.error("[MCP Error]", error);
    };

    process.on("SIGINT", async () => {
      await this.server.close();
      process.exit(0);
    });
  }

  private setupHandlers(): void {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: TOOLS
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      const safeArgs = args || {};

      try {
        switch (name) {
          case "list_models":
            return await this.handleListModels(safeArgs);
          case "list_assets":
            return await this.handleListAssets(safeArgs);
          case "create_asset":
            return await this.handleCreateAsset(safeArgs);
          case "upload_asset":
            return await this.handleUploadAsset(safeArgs);
          case "list_generations":
            return await this.handleListGenerations(safeArgs);
          case "generate_video":
            return await this.handleGenerateVideo(safeArgs);
          case "generate_video_with_tts":
            return await this.handleGenerateVideoWithTTS(safeArgs);
          case "generate_text_to_speech":
            return await this.handleGenerateTextToSpeech(safeArgs);
          case "generate_image":
            return await this.handleGenerateImage(safeArgs);
          case "get_generation_status":
            return await this.handleGetGenerationStatus(safeArgs);
          case "get_credits":
            return await this.handleGetCredits(safeArgs);
          default:
            throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
        }
      } catch (error) {
        if (error instanceof McpError) throw error;
        if (axios.isAxiosError(error)) throw this.handleAxiosError(error);
        throw new McpError(ErrorCode.InternalError, String(error));
      }
    });
  }

  private handleAxiosError(error: AxiosError): McpError {
    const status = error.response?.status;
    const data = error.response?.data as Record<string, unknown> | undefined;
    const message = (data?.detail as string) || (data?.message as string) || error.message;

    if (status === 401 || status === 403) {
      return new McpError(
        ErrorCode.InvalidRequest,
        `Authentication failed: ${message}. Check your HEDRA_API_KEY.`
      );
    }

    if (status === 404) {
      return new McpError(
        ErrorCode.InvalidRequest,
        `Resource not found: ${message}`
      );
    }

    if (status === 429) {
      const retryAfter = error.response?.headers["retry-after"];
      return new McpError(
        ErrorCode.InternalError,
        `Rate limit exceeded: ${message}${retryAfter ? `. Retry after ${retryAfter} seconds` : ""}`
      );
    }

    if (status === 400 || status === 422) {
      return new McpError(
        ErrorCode.InvalidParams,
        `Invalid request: ${message}`
      );
    }

    if (status && status >= 500) {
      return new McpError(
        ErrorCode.InternalError,
        `Hedra server error: ${message}`
      );
    }

    return new McpError(
      ErrorCode.InternalError,
      `API request failed: ${message}`
    );
  }

  private formatResponse(data: unknown): { content: Array<{ type: string; text: string }> } {
    return {
      content: [{
        type: "text",
        text: JSON.stringify(data, null, 2)
      }]
    };
  }

  // Handler implementations

  private async handleListModels(args: Record<string, unknown>) {
    const params: Record<string, unknown> = {};
    if (args.types) {
      params.types = args.types;
    }

    const response = await this.axiosInstance.get("/models", { params });
    return this.formatResponse(response.data);
  }

  private async handleListAssets(args: Record<string, unknown>) {
    if (!args.type) {
      throw new McpError(ErrorCode.InvalidParams, "type is required");
    }

    const params: Record<string, unknown> = {
      type: args.type
    };
    if (args.ids) {
      params.ids = args.ids;
    }

    const response = await this.axiosInstance.get("/assets", { params });
    return this.formatResponse(response.data);
  }

  private async handleCreateAsset(args: Record<string, unknown>) {
    if (!args.name) {
      throw new McpError(ErrorCode.InvalidParams, "name is required");
    }
    if (!args.type) {
      throw new McpError(ErrorCode.InvalidParams, "type is required");
    }

    const response = await this.axiosInstance.post("/assets", {
      name: args.name,
      type: args.type
    });
    return this.formatResponse(response.data);
  }

  private async handleUploadAsset(args: Record<string, unknown>) {
    if (!args.id) {
      throw new McpError(ErrorCode.InvalidParams, "id is required");
    }
    if (!args.file_base64) {
      throw new McpError(ErrorCode.InvalidParams, "file_base64 is required");
    }
    if (!args.filename) {
      throw new McpError(ErrorCode.InvalidParams, "filename is required");
    }

    const fileBuffer = Buffer.from(args.file_base64 as string, "base64");
    const formData = new FormData();
    formData.append("file", fileBuffer, args.filename as string);

    // Use axios directly to avoid Content-Type conflict with default JSON headers
    const response = await axios.post(
      `${this.config.baseUrl}/assets/${args.id}/upload`,
      formData,
      {
        headers: {
          ...formData.getHeaders(),
          "X-API-Key": this.config.apiKey
        },
        timeout: this.config.timeout || 60000
      }
    );
    return this.formatResponse(response.data);
  }

  private async handleListGenerations(args: Record<string, unknown>) {
    const pagingParams: Record<string, unknown> = {
      limit: args.limit || 100,
      offset: args.offset || 0
    };

    const params: Record<string, unknown> = {
      paging_params: JSON.stringify(pagingParams)
    };

    if (args.type) params.type = args.type;
    if (args.created_before) params.created_before = args.created_before;
    if (args.created_after) params.created_after = args.created_after;
    if (args.prompt_query) params.prompt_query = args.prompt_query;

    const response = await this.axiosInstance.get("/generations", { params });
    return this.formatResponse(response.data);
  }

  private async handleGenerateVideo(args: Record<string, unknown>) {
    if (!args.ai_model_id) {
      throw new McpError(ErrorCode.InvalidParams, "ai_model_id is required");
    }
    if (!args.text_prompt) {
      throw new McpError(ErrorCode.InvalidParams, "text_prompt is required");
    }

    const body: Record<string, unknown> = {
      type: "video",
      ai_model_id: args.ai_model_id,
      generated_video_inputs: {
        text_prompt: args.text_prompt,
        ai_model_id: args.ai_model_id
      }
    };

    // Add optional parameters
    if (args.start_keyframe_id) body.start_keyframe_id = args.start_keyframe_id;
    if (args.start_keyframe_url) body.start_keyframe_url = args.start_keyframe_url;
    if (args.end_keyframe_id) body.end_keyframe_id = args.end_keyframe_id;
    if (args.audio_id) body.audio_id = args.audio_id;
    if (args.batch_size) body.batch_size = args.batch_size;

    const videoInputs = body.generated_video_inputs as Record<string, unknown>;
    if (args.resolution) videoInputs.resolution = args.resolution;
    if (args.aspect_ratio) videoInputs.aspect_ratio = args.aspect_ratio;
    if (args.duration_ms) videoInputs.duration_ms = args.duration_ms;
    if (args.seed) videoInputs.seed = args.seed;

    const response = await this.axiosInstance.post("/generations", body);
    return this.formatResponse(response.data);
  }

  private async handleGenerateVideoWithTTS(args: Record<string, unknown>) {
    if (!args.ai_model_id) {
      throw new McpError(ErrorCode.InvalidParams, "ai_model_id is required");
    }
    if (!args.text_prompt) {
      throw new McpError(ErrorCode.InvalidParams, "text_prompt is required");
    }
    if (!args.voice_id) {
      throw new McpError(ErrorCode.InvalidParams, "voice_id is required");
    }
    if (!args.speech_text) {
      throw new McpError(ErrorCode.InvalidParams, "speech_text is required");
    }

    const audioGeneration: Record<string, unknown> = {
      type: "text_to_speech",
      voice_id: args.voice_id,
      text: args.speech_text
    };

    if (args.stability !== undefined) audioGeneration.stability = args.stability;
    if (args.speed !== undefined) audioGeneration.speed = args.speed;

    const body: Record<string, unknown> = {
      type: "video",
      ai_model_id: args.ai_model_id,
      generated_video_inputs: {
        text_prompt: args.text_prompt,
        ai_model_id: args.ai_model_id
      },
      audio_generation: audioGeneration
    };

    if (args.start_keyframe_id) body.start_keyframe_id = args.start_keyframe_id;

    const videoInputs = body.generated_video_inputs as Record<string, unknown>;
    if (args.resolution) videoInputs.resolution = args.resolution;
    if (args.aspect_ratio) videoInputs.aspect_ratio = args.aspect_ratio;

    const response = await this.axiosInstance.post("/generations", body);
    return this.formatResponse(response.data);
  }

  private async handleGenerateTextToSpeech(args: Record<string, unknown>) {
    if (!args.voice_id) {
      throw new McpError(ErrorCode.InvalidParams, "voice_id is required");
    }
    if (!args.text) {
      throw new McpError(ErrorCode.InvalidParams, "text is required");
    }

    const body: Record<string, unknown> = {
      type: "text_to_speech",
      voice_id: args.voice_id,
      text: args.text
    };

    if (args.model_id) body.model_id = args.model_id;
    if (args.stability !== undefined) body.stability = args.stability;
    if (args.speed !== undefined) body.speed = args.speed;
    if (args.language) body.language = args.language;

    const response = await this.axiosInstance.post("/generations", body);
    return this.formatResponse(response.data);
  }

  private async handleGenerateImage(args: Record<string, unknown>) {
    if (!args.text_prompt) {
      throw new McpError(ErrorCode.InvalidParams, "text_prompt is required");
    }

    const body: Record<string, unknown> = {
      type: "image",
      generated_image_inputs: {
        text_prompt: args.text_prompt
      }
    };

    const imageInputs = body.generated_image_inputs as Record<string, unknown>;
    if (args.ai_model_id) {
      body.ai_model_id = args.ai_model_id;
      imageInputs.ai_model_id = args.ai_model_id;
    }
    if (args.aspect_ratio) imageInputs.aspect_ratio = args.aspect_ratio;
    if (args.seed !== undefined) imageInputs.seed = args.seed;

    const response = await this.axiosInstance.post("/generations", body);
    return this.formatResponse(response.data);
  }

  private async handleGetGenerationStatus(args: Record<string, unknown>) {
    if (!args.generation_id) {
      throw new McpError(ErrorCode.InvalidParams, "generation_id is required");
    }

    const response = await this.axiosInstance.get(
      `/generations/${args.generation_id}/status`
    );
    return this.formatResponse(response.data);
  }

  private async handleGetCredits(_args: Record<string, unknown>) {
    const response = await this.axiosInstance.get("/billing/credits");
    return this.formatResponse(response.data);
  }

  async run(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("Hedra MCP Server running on stdio");
  }
}

// Main entry point
const apiKey = process.env.HEDRA_API_KEY;
if (!apiKey) {
  console.error("Error: HEDRA_API_KEY environment variable is required");
  console.error("Get your API key from https://hedra.com/api-profile");
  process.exit(1);
}

const config: ServerConfig = {
  apiKey,
  baseUrl: process.env.HEDRA_BASE_URL || "https://api.hedra.com/web-app/public",
  timeout: parseInt(process.env.HEDRA_TIMEOUT || "60000", 10)
};

const server = new HedraMCPServer(config);
server.run().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
