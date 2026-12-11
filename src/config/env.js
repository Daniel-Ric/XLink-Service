import "dotenv/config";
import Joi from "joi";

const schema = Joi.object({
    PORT: Joi.number().default(3000),
    NODE_ENV: Joi.string().valid("development", "production", "test").default("development"),
    CORS_ORIGIN: Joi.string().default("*"),
    JWT_SECRET: Joi.string().min(16).required(),
    JWT_EXPIRES_IN: Joi.string().default("1h"),
    JWT_ISSUER: Joi.string().default("xlink-service"),
    JWT_AUDIENCE: Joi.string().default("xlink-api"),
    CLIENT_ID: Joi.string().required(),
    MICROSOFT_AUTH_MODE: Joi.string().valid("auto", "legacy", "modern").default("auto"),
    MICROSOFT_OAUTH_REDIRECT_URI: Joi.string().uri({scheme: ["https"]}).optional(),
    MICROSOFT_OAUTH_FRONTEND_REDIRECT_URI: Joi.string().uri({scheme: ["https"]}).optional(),
    MICROSOFT_OAUTH_CLIENT_SECRET: Joi.string().optional(),
    MICROSOFT_OAUTH_TTL_MS: Joi.number().integer().min(60000).max(900000).default(300000),
    HTTP_TIMEOUT_MS: Joi.number().default(15000),
    LOG_LEVEL: Joi.string().default("info"),
    LOG_PRETTY: Joi.when("NODE_ENV", {
        is: "production",
        then: Joi.boolean().truthy("true").falsy("false").default(false),
        otherwise: Joi.boolean().truthy("true").falsy("false").default(true)
    }),
    MC_GAME_VERSION: Joi.string().default("1.21.62"),
    MC_PLATFORM: Joi.string().default("Windows10"),
    PLAYFAB_TITLE_ID: Joi.string().default("20ca2"),
    ACCEPT_LANGUAGE: Joi.string().default("en-US"),
    XAL_CLIENT_ID: Joi.string().optional(),
    XAL_TITLE_ID: Joi.alternatives().try(Joi.number(), Joi.string()).default(1739947436),
    XAL_SANDBOX: Joi.string().default("RETAIL"),
    XAL_DEVICE_TYPE: Joi.string().default("Android"),
    XAL_DEVICE_VERSION: Joi.string().default("13"),
    XAL_USER_AGENT: Joi.string().default("XAL Android 2025.04.20250326.000"),
    XSAPI_SESSION_TTL_MS: Joi.number().default(600000),
    MC_REDEEM_PURCHASE_RELYING_PARTY: Joi.string().uri({scheme: ["https", "http", "rp"]}).optional(),
    REDEEM_FLIGHTS_JSON: Joi.string().optional(),
    REDEEM_USER_AGENT: Joi.string().optional(),
    REDEEM_SEC_CH_UA: Joi.string().optional(),
    REDEEM_CV_BASE: Joi.string().optional(),
    REDEEM_CLIENT_TYPE: Joi.string().default("MinecraftNet"),
    REDEEM_DEVICE_FAMILY: Joi.string().default("Web"),
    SWAGGER_ENABLED: Joi.boolean().truthy("true").falsy("false").default(true),
    SWAGGER_SERVER_URL: Joi.string().uri().optional(),
    TRUST_PROXY: Joi.alternatives().try(Joi.boolean(), Joi.string()).default("loopback")
}).unknown(true);

const {value, error} = schema.validate(process.env, {abortEarly: false});
if (error) {
    console.error("❌ Invalid environment configuration:", error.message);
    process.exit(1);
}

if (value.TRUST_PROXY === true) value.TRUST_PROXY = "loopback";
if (!value.XAL_CLIENT_ID) value.XAL_CLIENT_ID = value.CLIENT_ID;

export const env = value;
