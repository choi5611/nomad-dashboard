import { useState } from "react"
import { POST_CATEGORY_IDS } from "@/constants/categories"
import { TEXT_LIMITS } from "@/constants/limits"
import { usePostEdit } from "@/hooks/usePostEdit"
import { useT } from "@/store/useLocale"
import CategoryPicker from "./CategoryPicker"
import EditTextDialog from "./EditTextDialog"

interface EditPostDialogProps {
  post: { id: string; content: string; category: string }
  onClose: () => void
}

// 내 글 고치기: 내용과 카테고리만 (도시·사진은 그대로)
export default function EditPostDialog({ post, onClose }: EditPostDialogProps) {
  const t = useT()
  const editPost = usePostEdit(post.id)
  // 지금은 없는 옛 카테고리의 글은 DB가 받지 않으므로 첫 번째로
  const [category, setCategory] = useState(POST_CATEGORY_IDS.includes(post.category) ? post.category : POST_CATEGORY_IDS[0])

  return (
    <EditTextDialog
      title={t.feed.editPost}
      initialText={post.content}
      maxLength={TEXT_LIMITS.post}
      rows={8}
      otherChanged={category !== post.category}
      onSave={(text) => editPost(text, category)}
      savedMessage={t.feed.postEdited}
      goneMessage={t.feed.postNotEditable}
      onClose={onClose}
    >
      <div className="mb-4"><CategoryPicker value={category} onChange={setCategory} /></div>
    </EditTextDialog>
  )
}
