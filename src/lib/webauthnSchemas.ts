/**
 * Runtime validators for the WebAuthn option payloads the gateway returns.
 * `satisfies` ties each one to the @simplewebauthn/browser type at compile time.
 */
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { z } from "zod";

const transport = z.enum([
  "ble",
  "cable",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
]);
const hint = z.enum(["hybrid", "security-key", "client-device"]);
const verification = z.enum(["discouraged", "preferred", "required"]);
const descriptor = z.object({
  id: z.string(),
  type: z.literal("public-key"),
  transports: z.array(transport).exactOptional(),
});
const extensions = z.object({
  appid: z.string().exactOptional(),
  credProps: z.boolean().exactOptional(),
  hmacCreateSecret: z.boolean().exactOptional(),
  minPinLength: z.boolean().exactOptional(),
});

export const requestOptionsSchema = z.object({
  challenge: z.string(),
  timeout: z.number().exactOptional(),
  rpId: z.string().exactOptional(),
  allowCredentials: z.array(descriptor).exactOptional(),
  userVerification: verification.exactOptional(),
  hints: z.array(hint).exactOptional(),
  extensions: extensions.exactOptional(),
}) satisfies z.ZodType<PublicKeyCredentialRequestOptionsJSON>;

export const creationOptionsSchema = z.object({
  rp: z.object({ id: z.string().exactOptional(), name: z.string() }),
  user: z.object({
    id: z.string(),
    name: z.string(),
    displayName: z.string(),
  }),
  challenge: z.string(),
  pubKeyCredParams: z.array(
    z.object({ alg: z.number(), type: z.literal("public-key") }),
  ),
  timeout: z.number().exactOptional(),
  excludeCredentials: z.array(descriptor).exactOptional(),
  authenticatorSelection: z
    .object({
      authenticatorAttachment: z
        .enum(["cross-platform", "platform"])
        .exactOptional(),
      requireResidentKey: z.boolean().exactOptional(),
      residentKey: verification.exactOptional(),
      userVerification: verification.exactOptional(),
    })
    .exactOptional(),
  hints: z.array(hint).exactOptional(),
  attestation: z
    .enum(["direct", "enterprise", "indirect", "none"])
    .exactOptional(),
  attestationFormats: z
    .array(
      z.enum([
        "fido-u2f",
        "packed",
        "android-safetynet",
        "android-key",
        "tpm",
        "apple",
        "none",
      ]),
    )
    .exactOptional(),
  extensions: extensions.exactOptional(),
}) satisfies z.ZodType<PublicKeyCredentialCreationOptionsJSON>;

export const stepUpResultSchema = z.discriminatedUnion("required", [
  z.object({ required: z.literal(false) }),
  z.object({ required: z.literal(true), options: requestOptionsSchema }),
]);
