import { useNavigate } from '@tanstack/react-router'
import { OnboardingWizard } from '~/components/OnboardingWizard'
import {
  getOnboardingActiveStep,
  markOnboardingCompleted,
  setOnboardingSkipped,
} from '~/lib/onboarding'
import type { OnboardingStep } from '~/lib/onboarding'

export function OnboardingPage({
  initialStep,
}: {
  initialStep?: OnboardingStep
}) {
  const navigate = useNavigate()
  const resolvedStep = initialStep ?? getOnboardingActiveStep() ?? 1

  return (
    <OnboardingWizard
      initialStep={resolvedStep}
      onComplete={() => {
        markOnboardingCompleted()
        void navigate({ to: '/', replace: true })
      }}
      onSkip={() => {
        setOnboardingSkipped()
        void navigate({ to: '/', replace: true })
      }}
    />
  )
}
