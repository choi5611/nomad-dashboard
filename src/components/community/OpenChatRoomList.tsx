import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles, Plus, Loader2, Search } from "lucide-react";
import OpenChatRoomItem from "./OpenChatRoomItem";
import ErrorState from "@/components/common/ErrorState";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/store/useStore";
import { useOpenRooms } from "@/hooks/useOpenRooms";
import { useDebounce } from "@/hooks/useDebounce";
import { toast } from "sonner";
import { userErrorMessage } from "@/utils/errorMessage";
import type { ChatRoom } from "@/types/friend";
import type { User } from "@supabase/supabase-js";
import CreateChatModal from "./CreateChatModal";
import RoomPreviewModal from "./RoomPreviewModal"; // 추가
import { getT, useT } from "@/store/useLocale";

interface OpenChatRoomListProps {
  user: User | null;
  onRoomClick: (roomId: string, roomName: string) => void;
  onRoomCreated?: (roomId: string, roomName: string, isOpen: boolean) => void;
}

export default function OpenChatRoomList({
  user,
  onRoomClick,
  onRoomCreated,
}: OpenChatRoomListProps) {
  // 들어간 방은 스토어가 실시간으로 갖고 있다 (useRealtimeSync가 room_members를 구독)
  const t = useT();
  const joinedRooms = useStore((s) => s.joinedRooms);
  // 부모(ChatSidebar)가 다시 그리지 않아도 배지가 바뀌게 직접 구독 (CH-08과 같은 이유)
  const roomUnread = useStore((s) => s.unreadState.rooms);
  const openLoginModal = useStore((s) => s.openLoginModal);
  const queryClient = useQueryClient();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<ChatRoom | null>(null);
  const [searchTerm, setSearchTerm] = useState("");

  // 검색은 서버가 (이름·설명·태그), 입력이 멈추면 보냄
  const searched = useDebounce(searchTerm.trim(), 300);
  const { data: rooms = [], isPending, isError, refetch } = useOpenRooms(searched);

  const handleRoomClick = (room: ChatRoom) => {
    // 이미 참여 중인 방이면 미리보기 없이 바로 입장
    if (joinedRooms.some((r) => r.id === room.id)) {
      onRoomClick(room.id, room.name);
      return;
    }
    setSelectedRoom(room);
    setIsPreviewOpen(true);
  };

  const handleJoin = async (roomId: string, roomName: string) => {
    // 비로그인: 아무 반응 없이 끝나지 않게 로그인 창을 연다
    if (!user) {
      setIsPreviewOpen(false);
      openLoginModal();
      return;
    }

    // room_members에 추가 — 중복 가입(23505)만 통과, 그 외 실패 시 입장 중단
    // (멤버십 없이 입장하면 히스토리가 잠긴 빈 방으로 보임)
    const { error } = await supabase
      .from("room_members")
      .insert({ room_id: roomId, user_id: user.id });

    if (error && error.code !== "23505") {
      console.error("Join error:", error);
      toast.error(getT().chat.joinFailed(userErrorMessage(error)));
      // 그 사이 내려가거나 지워진 라운지면 목록에서도 빠지게
      queryClient.invalidateQueries({ queryKey: ["open-rooms"] });
      return;
    }

    setIsPreviewOpen(false);
    onRoomClick(roomId, roomName);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header & Actions */}
      <div className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-bold text-amber-500 uppercase tracking-widest flex items-center gap-2">
            <Sparkles className="w-3 h-3" /> <span>{t.chat.anonLounges}</span>
          </h3>
          <button
            onClick={() => (user ? setIsModalOpen(true) : openLoginModal())}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 border border-amber-500/20 rounded-xl text-[11px] font-bold transition-all group"
          >
            <Plus className="w-3 h-3 group-hover:rotate-90 transition-transform" />
            {t.chat.createLounge}
          </button>
        </div>

        {/* Search Bar */}
        <div className="relative group">
          <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
            <Search className="w-3.5 h-3.5 text-white/20 group-focus-within:text-amber-500 transition-colors" />
          </div>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t.chat.searchLounges}
            className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-4 py-2 text-[11px] text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 focus:border-amber-500/50 transition-all font-mono"
          />
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-3 no-scrollbar">
        {isPending ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 grayscale opacity-50">
            <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
            <p className="text-[11px] text-white font-mono tracking-widest uppercase">
              {t.chat.loadingLounges}
            </p>
          </div>
        ) : isError ? (
          <ErrorState message={t.chat.loungesLoadFailed} onRetry={() => refetch()} />
        ) : rooms.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center gap-4 border border-dashed border-white/5 rounded-3xl bg-white/[0.02]">
            <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center">
              <Sparkles className="w-6 h-6 text-white/10" />
            </div>
            <div>
              <p className="text-xs text-white/60 font-bold">
                {searched ? t.chat.noSearchResults : t.chat.noLounges}
              </p>
              {!searched && (
                <p className="text-[11px] text-white/50 uppercase mt-1">
                  {t.chat.firstLounge}
                </p>
              )}
            </div>
          </div>
        ) : (
          rooms.map((room) => (
            <OpenChatRoomItem
              key={room.id}
              name={room.name}
              description={room.description || ""}
              tags={room.tags || []}
              // 나간 방의 남은 안 읽음은 보이지 않게 (selectUnreadCounts와 같은 규칙)
              unreadCount={joinedRooms.some((r) => r.id === room.id) ? roomUnread[room.id] || 0 : 0}
              onClick={() => handleRoomClick(room)}
            />
          ))
        )}
      </div>

      {/* Modals */}
      <CreateChatModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={(id, name, isOpen) => {
          if (onRoomCreated) {
            onRoomCreated(id, name, isOpen ?? true);
          } else {
            onRoomClick(id, name);
          }
          queryClient.invalidateQueries({ queryKey: ["open-rooms"] });
        }}
      />

      <RoomPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        room={selectedRoom}
        onJoin={handleJoin}
      />
    </div>
  );
}
