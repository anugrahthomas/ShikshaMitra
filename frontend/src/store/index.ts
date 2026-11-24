import { configureStore } from "@reduxjs/toolkit";
import { authApi } from "./authApi.ts";
import authReducer from "./authSlice.ts";
import callReducer from "./callSlice.ts";

export const store = configureStore({
  reducer: {
    [authApi.reducerPath]: authApi.reducer,
    auth: authReducer,
    call: callReducer,
  },
  middleware: (getDefault) => getDefault().concat(authApi.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
