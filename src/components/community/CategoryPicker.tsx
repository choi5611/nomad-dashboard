import { POST_CATEGORY_IDS, postCategory } from "@/constants/categories"

/** 글 카테고리 고르기 (글쓰기·글 수정이 같이 씀) */
export default function CategoryPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {/* 예전엔 피드 탭 목록을 그대로 써서 '노마드'(사용자 검색 탭)를 고를 수 있었고 '카페'는 없었음 (BUG-02) */}
      {POST_CATEGORY_IDS.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          aria-pressed={value === id}
          className={`px-4 py-2 rounded-xl border text-sm transition-all ${
            value === id
              ? "bg-cyan-500 border-cyan-500 text-white shadow-lg shadow-cyan-900/20"
              : "bg-white/5 border-white/10 text-white/60 hover:bg-white/10"
          }`}
        >
          {postCategory(id).label}
        </button>
      ))}
    </div>
  )
}
