import Alpine from 'alpinejs'
import persist from '@alpinejs/persist'
import dryerForm from './dryer-form'

Alpine.plugin(persist)
Alpine.data('dryerForm', dryerForm)

window.Alpine = Alpine
Alpine.start()
