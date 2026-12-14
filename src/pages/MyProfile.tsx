import { useApp, useT } from '../lib/app'
import { ProfileForm } from '../components/ProfileForm'
import { TopBar } from '../components/ui'

export default function MyProfile() {
  const T = useT()
  const { me } = useApp()
  return (
    <>
      <TopBar title={T('My profile', 'मेरो प्रोफाइल')} back />
      <div className="page">{me && <ProfileForm member={me} />}</div>
    </>
  )
}
