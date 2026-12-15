/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./frontend/**/*.{html,js}",
    "./minitool/**/*.{html,js}"
  ],
  darkMode: "media",
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#EEF5FF",
          100: "#DBEAFE",
          500: "#2563EB",
          600: "#1D4ED8",
          700: "#1E40AF"
        },
        amberx: {
          50: "#FFF7ED",
          500: "#EA7A1C",
          600: "#D97706"
        },
        surface: {
          light: "#F4F6FA",
          dark: "#0B0F19",
          cardDark: "#131926",
          subtleDark: "#1B2335",
          borderDark: "#243047"
        }
      },
      boxShadow: {
        card: "0 8px 24px -10px rgba(15, 23, 42, 0.10), 0 2px 6px -2px rgba(15, 23, 42, 0.05)",
        control: "0 2px 6px -1px rgba(15, 23, 42, 0.06)",
        sheet: "0 -12px 32px rgba(15, 23, 42, 0.22)",
        tip: "0 8px 20px rgba(15, 23, 42, 0.28)"
      }
    }
  },
  // Disable CSS Color Level 4 space-separated rgb(r g b / var(--tw-*-opacity)) so output is 100% Chrome 61 compatible
  corePlugins: {
    preflight: false,
    textOpacity: false,
    backgroundOpacity: false,
    borderOpacity: false,
    ringOpacity: false,
    divideOpacity: false,
    placeholderOpacity: false,
    backdropFilter: false,
    gap: false,
    aspectRatio: false
    // 注意：不要关闭 inset 插件——Tailwind 3.4 的 top/right/bottom/left 工具类也由它生成，
    // 关闭会导致城市弹窗 fixed 定位失效。项目未使用 inset-0（Chrome 61 不支持 inset 简写），
    // 仅使用 top/right/bottom/left，兼容性不受影响。
  },
  plugins: []
};
