// TC-46: image uploads sized by plan. Free: resized to 1600px (fast, light). Premium: HD, up to 4096px / ~8 MB
// kept as close to the original as possible.
import { prepareImage } from "../components/imageTools.js";
import { uploadPostImage } from "../communities/communityService.js";
import { getCachedProfile } from "../profiles/liveProfiles.jsx";
import { auth } from "../firebase.js";
import { hasPremiumAccess } from "./premium.js";

export const myPremium = () => hasPremiumAccess(getCachedProfile(auth?.currentUser?.uid || ""));

export async function uploadTieredImage(file, premium = myPremium()) {
  if (!file?.type?.startsWith("image/")) throw new Error("Images only (JPG, PNG, WEBP or GIF).");
  const opts = premium ? { maxEdge: 4096, maxBytes: 7.9 * 1024 * 1024, quality: 0.92 } : { maxEdge: 1600, maxBytes: 1.2 * 1024 * 1024, quality: 0.82 };
  const { file: ready } = await prepareImage(file, opts);
  return uploadPostImage(ready);
}
