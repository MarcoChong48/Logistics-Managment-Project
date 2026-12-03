export const LMS_LIVE = import.meta.env.VITE_LMS_LIVE === "1";
export const DELIVERY_LIVE = LMS_LIVE && import.meta.env.BASE_URL === "/delivery/redesign/";
export const WAREHOUSE_LIVE = LMS_LIVE && import.meta.env.BASE_URL === "/warehouse/redesign/";

export const LIVE_LOGIN_PAGE = "/shared/shared-login.html";
export const LIVE_WELCOME_PAGE = "/shared/shared-welcome.html";
export const LIVE_PASSWORD_PAGE = "/shared/shared-change-password.html";

export function changePasswordLink() {
  return LMS_LIVE ? new URL(LIVE_PASSWORD_PAGE, window.location.origin).href : "/change-password";
}
