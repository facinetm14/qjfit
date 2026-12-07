<template>
  <div class="atmosphere" aria-hidden="true" />

  <AppHeader :checks-left="flow.checksLeft.value" />

  <main class="stage">
    <div class="wrap">
      <UploadPanel
        v-if="flow.panel.value === 'upload'"
        :file="flow.selectedFile.value"
        :file-error="flow.fileError.value"
        :pool-stats="flow.poolStats"
        :is-preview-open="flow.isPreviewOpen.value"
        :preview-markdown="flow.previewMarkdown.value"
        :hidden-passages="flow.hiddenPassages.value"
        :is-preview-loading="flow.isPreviewLoading.value"
        :preview-error="flow.previewError.value"
        @cv-uploaded="flow.selectFile"
        @cv-submitted="flow.runCheck"
        @cv-preview-toggled="flow.togglePreview"
        @cv-preview-hidden="flow.hidePreviewPassage"
        @cv-preview-restored="flow.restorePreviewPassage"
      />
      <ScanningPanel v-else-if="flow.panel.value === 'scanning'" />
      <ResultsPanel
        v-else-if="flow.panel.value === 'results'"
        :jobs="flow.results.value"
        :report="flow.report.value"
        :attempt-returned="flow.attemptReturned.value"
        @retry="flow.reset"
      />
      <LimitedPanel v-else-if="flow.panel.value === 'limited'" :reset-at="flow.resetAt.value ?? new Date()" />
      <ErrorPanel
        v-else-if="flow.panel.value === 'error'"
        :message="flow.errorMessage.value ?? 'Something went wrong. Please try again.'"
        :attempt-returned="flow.attemptReturned.value"
        @retry="flow.reset"
      />
    </div>
  </main>

  <AppFooter />
</template>

<script setup lang="ts">
import AppHeader from "./components/AppHeader.vue";
import AppFooter from "./components/AppFooter.vue";
import UploadPanel from "./components/UploadPanel.vue";
import ScanningPanel from "./components/ScanningPanel.vue";
import ResultsPanel from "./components/ResultsPanel.vue";
import LimitedPanel from "./components/LimitedPanel.vue";
import ErrorPanel from "./components/ErrorPanel.vue";
import { useMatchFlow } from "./composables/useMatchFlow.js";

const flow = useMatchFlow();
</script>

<style scoped>
.stage {
  position: relative;
  z-index: 1;
  padding: var(--space-8) 0 var(--space-7);
  min-height: 60vh;
}
</style>
