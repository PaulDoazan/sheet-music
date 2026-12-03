<script setup lang="ts">
/** Modale « Profil » : renommer ou supprimer le profil de réglages actif. */
import { computed, ref, watch } from 'vue'
import { mdiCheck, mdiClose, mdiDeleteOutline } from '@mdi/js'
import { cleanProfileName, PROFILE_NAME_MAX } from '../profiles'

const props = defineProps<{ modelValue: boolean; name: string; canDelete: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [boolean]; rename: [string]; remove: [] }>()

const draft = ref(props.name)
const confirming = ref(false)
const input = ref<HTMLInputElement>()
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    draft.value = props.name
    confirming.value = false
  },
)
const valid = computed(() => cleanProfileName(draft.value) !== null)

function close() {
  emit('update:modelValue', false)
}
function save() {
  if (!valid.value) return
  emit('rename', draft.value)
  close()
}
function remove() {
  if (!confirming.value) {
    confirming.value = true
    return
  }
  emit('remove')
  close()
}
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="420" @update:model-value="emit('update:modelValue', $event)" @after-enter="input?.select()">
    <form class="profile-dialog card" role="dialog" aria-labelledby="profile-title" @submit.prevent="save">
      <header class="head">
        <h2 id="profile-title">Profil</h2>
        <button class="bos-btn small round" type="button" aria-label="Fermer" @click="close">
          <v-icon :icon="mdiClose" size="18" />
        </button>
      </header>

      <label class="field">
        <span>Nom du profil</span>
        <input ref="input" v-model="draft" type="text" :maxlength="PROFILE_NAME_MAX" autocomplete="off" />
      </label>

      <div class="actions">
        <button
          v-if="canDelete"
          class="bos-btn danger"
          :class="{ confirming }"
          type="button"
          @click="remove"
        >
          <v-icon :icon="mdiDeleteOutline" size="18" />
          {{ confirming ? 'Confirmer la suppression' : 'Supprimer' }}
        </button>
        <button class="bos-btn primary" type="submit" :disabled="!valid">
          <v-icon :icon="mdiCheck" size="18" /> Valider
        </button>
      </div>
    </form>
  </v-dialog>
</template>

<style scoped>
.profile-dialog { display: flex; flex-direction: column; gap: 14px; padding: 14px 18px 18px; color: var(--ink); background: var(--card); }
.head { display: flex; align-items: center; justify-content: space-between; }
.head h2 { font-size: 1.3rem; }
.field { display: flex; flex-direction: column; gap: 4px; font-weight: 600; font-size: 0.9rem; }
.field input {
  font: inherit; font-weight: 400; font-size: 1rem; color: var(--ink); background: var(--paper);
  border: 2px solid var(--line); border-radius: 12px; padding: 8px 10px; outline: none; width: 100%; box-sizing: border-box;
}
.field input:focus { border-color: var(--ink); }
.actions { display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; }
.actions .bos-btn { gap: 6px; }
.danger { color: var(--bad); }
.danger.confirming { background: var(--bad); color: var(--paper); border-color: var(--bad); }
</style>
